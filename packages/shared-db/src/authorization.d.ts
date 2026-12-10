export interface DbConfig {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
}
export declare function buildConnectionString(cfg: DbConfig): string;
export declare function defaultDbConfig(): DbConfig;
export declare let pgPool: {
    query: (sql: string, params?: unknown[]) => Promise<{
        rows: Record<string, unknown>[];
    }>;
    end: () => Promise<void>;
} | null;
export declare const BYPASS_ROLES: Set<string>;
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
export declare class InMemoryAuthorizationProvider implements AuthorizationProvider {
    private memberships;
    setMembership(userId: string, projects: string[], rooms: string[]): void;
    getMembership(userId: string): {
        projects: string[];
        rooms: string[];
    } | undefined;
    clear(): void;
    accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
    accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
}
/**
 * PostgreSQL-backed provider. Decoupled from the `pg` package by accepting a
 * query function, so it can be unit-tested with a fake query and constructed
 * lazily (pg is an optional dependency that may not be installed).
 */
export declare class PostgresAuthorizationProvider implements AuthorizationProvider {
    private query;
    constructor(query: (sql: string, params?: unknown[]) => Promise<{
        rows: Array<Record<string, unknown>>;
    }>);
    accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
    accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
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
export declare function createPostgresAuthorizationProvider(cfg?: DbConfig): PostgresAuthorizationProvider | null;
/**
 * Looks up a document's owning project_id and tenant_id from the documents
 * table. Used by document-service to enforce data-scope against the document's
 * actual project before any file operation. Returns null when the document does
 * not exist.
 */
export declare function documentOwnership(documentId: string): Promise<{
    projectId: string;
    tenantId: string;
} | null>;
/**
 * Closes the pg Pool registered by createPostgresAuthorizationProvider.
 * Safe to call multiple times; resolves when the pool has ended.
 * Returns false if no pool was created.
 */
export declare function closePgPool(): Promise<boolean>;
/**
 * Manager used by services. Wraps any AuthorizationProvider and fails closed:
 * any lookup error yields an empty (deny-all) set so a database outage never
 * accidentally grants access.
 */
export declare class DbAuthorizationManager {
    private provider;
    constructor(provider: AuthorizationProvider);
    accessibleProjects(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
    accessibleRooms(role: string, userId: string, tenantId?: string): Promise<Set<string> | null>;
}
