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

export * from './authorization.js';
