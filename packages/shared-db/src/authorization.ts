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

// Roles that bypass project/room data scope entirely (company-wide access).
const BYPASS_ROLES = new Set(['Owner/Super Admin', 'General Manager']);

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
    let sql = `SELECT project_id FROM project_memberships WHERE user_id = $1`;
    const params: unknown[] = [userId];
    if (tenantId) {
      sql += ` AND EXISTS (SELECT 1 FROM projects p WHERE p.id = project_memberships.project_id AND p.tenant_id = $2)`;
      params.push(tenantId);
    }
    const { rows } = await this.query(sql, params);
    return new Set(rows.map((r) => String(r.project_id)));
  }

  async accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null> {
    if (BYPASS_ROLES.has(role)) return null;
    let sql = `SELECT room_id FROM room_memberships WHERE user_id = $1`;
    const params: unknown[] = [userId];
    if (tenantId) {
      sql += ` AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = room_memberships.room_id AND r.project_id IN (SELECT id FROM projects WHERE tenant_id = $2))`;
      params.push(tenantId);
    }
    const { rows } = await this.query(sql, params);
    return new Set(rows.map((r) => String(r.room_id)));
  }
}

/**
 * Builds a real PostgresAuthorizationProvider backed by a pg Pool. Returns null
 * when the `pg` package is not installed so the service can still start and fail
 * closed via the in-memory provider instead of crashing on import.
 */
export function createPostgresAuthorizationProvider(cfg?: DbConfig): PostgresAuthorizationProvider | null {
  let pg: { Pool: new (connectionString: string) => { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> } };
  try {
    pg = require('pg') as { Pool: new (connectionString: string) => { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> } };
  } catch {
    return null;
  }
  const connectionString = buildConnectionString(defaultDbConfig());
  const pool = new pg.Pool(connectionString);
  return new PostgresAuthorizationProvider((sql, params) => pool.query(sql, params));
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
