export interface DbConfig {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
}
export declare function buildConnectionString(cfg: DbConfig): string;
export declare function defaultDbConfig(): DbConfig;
export * from './authorization.js';
