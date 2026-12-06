export const DEFAULT_PORT = Number(process.env.PORT ?? 3000);
export const SERVICE_NAME = process.env.SERVICE_NAME ?? 'unknown';
export function getEnv(key: string, fallback?: string): string {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback ?? '';
  return v;
}
