import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// DbConfig shape kept local so this module does not pull packages/shared-db/src/index.ts
// into importing services' programs (avoids rootDir issues with monorepo path aliases).
export interface DbConfig { host: string; port: number; database: string; user: string; password: string; }
export function buildConnectionString(cfg: DbConfig): string {
  return `postgres://${cfg.user}:${cfg.password}@${cfg.host}:${cfg.port}/${cfg.database}`;
}
export function defaultDbConfig(): DbConfig {
  return {
    host: process.env.PGHOST ?? 'localhost',
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'enterprise',
    user: process.env.PGUSER ?? 'enterprise',
    password: process.env.PGPASSWORD ?? 'enterprise',
  };
}

// Singleton pg Pool created by createPostgresAuthorizationProvider, used for
// graceful shutdown (close on SIGTERM/SIGINT) and for service-owned queries
// (e.g. document ownership lookup). Exported so services can wire it into their
// process-exit handlers and use it for DB-backed lookups.
export let pgPool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end: () => Promise<void> } | null = null;

// Roles that bypass project/room data scope entirely (company-wide access).
export const BYPASS_ROLES = new Set(['Owner/Super Admin', 'General Manager']);

/**
 * AuthorizationProvider is the provider-neutral abstraction for data-scope (ABAC)
 * lookups. Implementations resolve the set of projects/rooms a user may access.
 *
 * null   => company-wide (all projects/rooms).
 * Set    => the explicit set of accessible ids (empty set = deny-all).
 *
 * Every method is async so a database-backed implementation can be swapped in
 * without changing callers. Failures are handled by DbAuthorizationManager which
 * fails closed (empty set) so access is never granted on a lookup error.
 */
export interface AuthorizationProvider {
  accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
  accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
}

/**
 * In-memory provider used in tests and in development when no database is
 * configured. Kept deliberately simple: userId -> accessible project/room ids.
 */
export class InMemoryAuthorizationProvider implements AuthorizationProvider {
  private memberships = new Map<string, { projects: string[]; rooms: string[] }>();

  setMembership(userId: string, projects: string[], rooms: string[]): void {
    this.memberships.set(userId, { projects, rooms });
  }

  getMembership(userId: string): { projects: string[]; rooms: string[] } | undefined {
    return this.memberships.get(userId);
  }

  clear(): void {
    this.memberships.clear();
  }

  async accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
    if (BYPASS_ROLES.has(role)) return null;
    const m = this.memberships.get(userId);
    return m ? new Set(m.projects) : new Set();
  }

  async accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
    if (BYPASS_ROLES.has(role)) return null;
    const m = this.memberships.get(userId);
    return m ? new Set(m.rooms) : new Set();
  }
}

/**
 * PostgreSQL-backed provider. Decoupled from the `pg` package by accepting a
 * query function, so it can be unit-tested with a fake query and constructed
 * lazily (pg is an optional dependency that may not be installed).
 */
export class PostgresAuthorizationProvider implements AuthorizationProvider {
  constructor(
    private query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>,
  ) {}

  async accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
    if (BYPASS_ROLES.has(role)) return null;
    // If tenantId not provided, look it up from users table (defense in depth).
    // This ensures tenant isolation even if caller forgets to pass tenantId.
    let resolvedTenantId = tenantId;
    if (!resolvedTenantId) {
      const { rows } = await this.query(`SELECT tenant_id FROM users WHERE id = $1 AND status = 'active'`, [userId]);
      if (!rows.length) return new Set(); // User not found or inactive -> deny all
      resolvedTenantId = String(rows[0].tenant_id);
    }
    // If caller provided tenantId, verify it matches user's actual tenant (extra security)
    if (tenantId) {
      const { rows } = await this.query(`SELECT tenant_id FROM users WHERE id = $1 AND status = 'active'`, [userId]);
      if (!rows.length || String(rows[0].tenant_id) !== tenantId) {
        return new Set(); // Tenant mismatch -> deny all
      }
    }
    let sql = `SELECT project_memberships.project_id FROM project_memberships
      INNER JOIN projects ON projects.id = project_memberships.project_id
      WHERE project_memberships.user_id = $1
        AND project_memberships.revoked_at IS NULL
        AND projects.status = 'active'
        AND projects.tenant_id = $2`;
    const params: unknown[] = [userId, resolvedTenantId];
    const { rows } = await this.query(sql, params);
    return new Set(rows.map((r) => String(r.project_id)));
  }

  async accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
    if (BYPASS_ROLES.has(role)) return null;
    // If tenantId not provided, look it up from users table (defense in depth).
    let resolvedTenantId = tenantId;
    if (!resolvedTenantId) {
      const { rows } = await this.query(`SELECT tenant_id FROM users WHERE id = $1 AND status = 'active'`, [userId]);
      if (!rows.length) return new Set();
      resolvedTenantId = String(rows[0].tenant_id);
    }
    // If caller provided tenantId, verify it matches user's actual tenant
    if (tenantId) {
      const { rows } = await this.query(`SELECT tenant_id FROM users WHERE id = $1 AND status = 'active'`, [userId]);
      if (!rows.length || String(rows[0].tenant_id) !== tenantId) {
        return new Set();
      }
    }
    let sql = `SELECT room_memberships.room_id FROM room_memberships
      INNER JOIN rooms ON rooms.id = room_memberships.room_id
      INNER JOIN projects ON projects.id = rooms.project_id
      WHERE room_memberships.user_id = $1
        AND room_memberships.revoked_at IS NULL
        AND rooms.status = 'active'
        AND projects.status = 'active'
        AND projects.tenant_id = $2`;
    const params: unknown[] = [userId, resolvedTenantId];
    const { rows } = await this.query(sql, params);
    return new Set(rows.map((r) => String(r.room_id)));
  }
}

/**
 * Builds a real PostgresAuthorizationProvider backed by a pg Pool. Returns null
 * when the `pg` package is not installed (e.g. tests / local dev without pg) so
 * callers can choose an in-memory provider explicitly. When pg IS installed the
 * returned provider is backed by a real pg Pool registered on `pgPool`.
 *
 * The created Pool is registered on the exported `pgPool` so services can call
 * `closePgPool()` on SIGTERM/SIGINT for graceful shutdown.
 *
 * Fail-closed behavior (no silent in-memory fallback in production) is enforced
 * by the service entry points: they must refuse to start in production when the
 * pg-backed provider is unavailable.
 */
export function createPostgresAuthorizationProvider(cfg?: DbConfig): PostgresAuthorizationProvider | null {
  let pg: { Pool: new (config: { connectionString: string; }) => { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end: () => Promise<void> } };
  try {
    pg = require('pg') as { Pool: new (config: { connectionString: string; }) => { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; end: () => Promise<void> } };
  } catch {
    return null;
  }
  const config = cfg ?? defaultDbConfig();
  const connectionString = buildConnectionString(config);
  const pool = new pg.Pool({ connectionString });
  pgPool = pool;
  return new PostgresAuthorizationProvider((sql, params) => pool.query(sql, params));
}

/**
 * Looks up a document's owning project_id and tenant_id from the documents
 * table. Used by document-service to enforce data-scope against the document's
 * actual project before any file operation. Returns null when the document does
 * not exist.
 */
export async function documentOwnership(documentId: string): Promise<{ projectId: string; tenantId: string } | null> {
  const pool = pgPool;
  if (!pool) return null;
  const { rows } = await pool.query(
    `SELECT project_id, tenant_id FROM documents WHERE id = $1`,
    [documentId],
  );
  if (!rows.length) return null;
  return { projectId: String(rows[0].project_id), tenantId: String(rows[0].tenant_id) };
}

/**
 * Closes the pg Pool registered by createPostgresAuthorizationProvider.
 * Safe to call multiple times; resolves when the pool has ended.
 * Returns false if no pool was created.
 */
export async function closePgPool(): Promise<boolean> {
  const pool = pgPool;
  if (!pool) return false;
  pgPool = null;
  await pool.end();
  return true;
}

/**
 * Manager used by services. Wraps any AuthorizationProvider and fails closed:
 * any lookup error yields an empty (deny-all) set so a database outage never
 * accidentally grants access.
 */
export class DbAuthorizationManager {
  constructor(private provider: AuthorizationProvider) {}

  async accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
    try {
      return await this.provider.accessibleProjects(role, userId, tenantId);
    } catch {
      return new Set();
    }
  }

  async accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
    try {
      return await this.provider.accessibleRooms(role, userId, tenantId);
    } catch {
      return new Set();
    }
  }
}
