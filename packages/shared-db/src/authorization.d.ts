export interface DbConfig {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
}
export declare function buildConnectionString(cfg: DbConfig): string;
export declare function defaultDbConfig(): DbConfig;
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
 * when the `pg` package is not installed so the service can still start and fail
 * closed via the in-memory provider instead of crashing on import.
 */
export declare function createPostgresAuthorizationProvider(cfg?: DbConfig): PostgresAuthorizationProvider | null;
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
