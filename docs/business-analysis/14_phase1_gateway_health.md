# Phase 1: API Gateway & Health Checks

## Scope
Establish the API Gateway as the single entry point for all three frontends with documented, versioned contracts, and implement health checks across all five backend services.

## Requirements from Specs
Source: All three specs §shared platform
- Every app connects via API Gateway with documented API contracts and clear versions.
- No frontend connects directly to database.
- Single Identity service manages users/sessions.
- RBAC + data-scope (ABAC/ownership) + RLS where needed.
- Server-side authorization on every request.

## Gateway Responsibilities
- Request routing to services.
- Authentication validation (delegated to auth-service).
- Authorization enforcement (per-endpoint, per-role, data-scope).
- Rate limiting.
- Request/response validation.
- API versioning (path or header).
- Observability (logs, metrics, tracing).

## Health Checks
Each backend service exposes `/health` endpoint (verified in test suite):
- api-gateway
- auth-service
- core-service
- document-service
- notification-service

Health check response: `{ "status": "ok" | "degraded" | "down", "service": "<name>", "checks": [...] }`

## Contract Management
- OpenAPI specs per service, versioned.
- Gateway aggregates or proxies to service specs.
- Breaking changes require new version; old version supported during transition.

## Infrastructure Verification (Current)
- Unit tests: 11 passing (shared packages + 5 services health tests).
- PostgreSQL SELECT 1: verified in prior run.
- Redis SET/GET/DELETE: verified in prior run.
- MinIO/S3 PUT/GET/DELETE: PASSED (scripts/s3-check.mjs — PUT 200, GET 200 content match, DELETE 204, confirm 404).
- GitHub Actions: NOT VERIFIED (gh CLI not installed).

## Open Items
- Gateway implementation not yet started (skeleton only).
- Service contracts not yet published.
- Rate limit policies not defined.
- Auth integration (JWT validation, session management) not implemented.
- RLS policies not defined in DB.