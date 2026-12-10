import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export function buildConnectionString(cfg) {
    return `postgres://${cfg.user}:${cfg.password}@${cfg.host}:${cfg.port}/${cfg.database}`;
}
export function defaultDbConfig() {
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
export let pgPool = null;
// Roles that bypass project/room data scope entirely (company-wide access).
export const BYPASS_ROLES = new Set(['Owner/Super Admin', 'General Manager']);
/**
 * In-memory provider used in tests and in development when no database is
 * configured. Kept deliberately simple: userId -> accessible project/room ids.
 */
export class InMemoryAuthorizationProvider {
    memberships = new Map();
    setMembership(userId, projects, rooms) {
        this.memberships.set(userId, { projects, rooms });
    }
    getMembership(userId) {
        return this.memberships.get(userId);
    }
    clear() {
        this.memberships.clear();
    }
    async accessibleProjects(role, userId, tenantId) {
        if (BYPASS_ROLES.has(role))
            return null;
        const m = this.memberships.get(userId);
        return m ? new Set(m.projects) : new Set();
    }
    async accessibleRooms(role, userId, tenantId) {
        if (BYPASS_ROLES.has(role))
            return null;
        const m = this.memberships.get(userId);
        return m ? new Set(m.rooms) : new Set();
    }
}
/**
 * PostgreSQL-backed provider. Decoupled from the `pg` package by accepting a
 * query function, so it can be unit-tested with a fake query and constructed
 * lazily (pg is an optional dependency that may not be installed).
 */
export class PostgresAuthorizationProvider {
    query;
    constructor(query) {
        this.query = query;
    }
    async accessibleProjects(role, userId, tenantId) {
        if (BYPASS_ROLES.has(role))
            return null;
        // If tenantId not provided, look it up from users table (defense in depth).
        // This ensures tenant isolation even if caller forgets to pass tenantId.
        let resolvedTenantId = tenantId;
        if (!resolvedTenantId) {
            const { rows } = await this.query(`SELECT tenant_id FROM users WHERE id = $1 AND status = 'active'`, [userId]);
            if (!rows.length)
                return new Set(); // User not found or inactive -> deny all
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
        const params = [userId, resolvedTenantId];
        const { rows } = await this.query(sql, params);
        return new Set(rows.map((r) => String(r.project_id)));
    }
    async accessibleRooms(role, userId, tenantId) {
        if (BYPASS_ROLES.has(role))
            return null;
        // If tenantId not provided, look it up from users table (defense in depth).
        let resolvedTenantId = tenantId;
        if (!resolvedTenantId) {
            const { rows } = await this.query(`SELECT tenant_id FROM users WHERE id = $1 AND status = 'active'`, [userId]);
            if (!rows.length)
                return new Set();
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
        const params = [userId, resolvedTenantId];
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
export function createPostgresAuthorizationProvider(cfg) {
    let pg;
    try {
        pg = require('pg');
    }
    catch {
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
export async function documentOwnership(documentId) {
    const pool = pgPool;
    if (!pool)
        return null;
    const { rows } = await pool.query(`SELECT project_id, tenant_id FROM documents WHERE id = $1`, [documentId]);
    if (!rows.length)
        return null;
    return { projectId: String(rows[0].project_id), tenantId: String(rows[0].tenant_id) };
}
/**
 * Closes the pg Pool registered by createPostgresAuthorizationProvider.
 * Safe to call multiple times; resolves when the pool has ended.
 * Returns false if no pool was created.
 */
export async function closePgPool() {
    const pool = pgPool;
    if (!pool)
        return false;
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
    provider;
    constructor(provider) {
        this.provider = provider;
    }
    async accessibleProjects(role, userId, tenantId) {
        try {
            return await this.provider.accessibleProjects(role, userId, tenantId);
        }
        catch {
            return new Set();
        }
    }
    async accessibleRooms(role, userId, tenantId) {
        try {
            return await this.provider.accessibleRooms(role, userId, tenantId);
        }
        catch {
            return new Set();
        }
    }
}
