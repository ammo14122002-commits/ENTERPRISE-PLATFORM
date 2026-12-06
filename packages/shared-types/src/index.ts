export type ApiResponse<T> = { data: T; correlationId?: string };
export type HealthStatus = { status: "ok" | "degraded" | "down"; timestamp: string };
export type ServiceInfo = { name: string; version: string };
