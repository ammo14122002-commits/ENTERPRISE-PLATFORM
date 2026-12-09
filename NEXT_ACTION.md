---
name: NEXT_ACTION
description: Next action tracking
metadata:
  node_type: project
  type: next_action
---

# CURRENT STATUS

## Phase 1 — IMPLEMENTATION COMPLETE, VERIFICATION COMPLETE (with disclosed gaps)

All Phase 1 implementation tasks and approved verification tasks completed. Tests pass across all suites:

- api-gateway: 41 pass
- auth-service: 18/18 PASS
- core-service: 15/15 PASS (8 RBAC + 7 data-scope)
- document-service: 14/14 PASS (7 RBAC + 7 data-scope)
- notification-service: 8/8 PASS
- shared-utils: 19/19 PASS
- shared-config: 2/2 PASS
- shared-db: 11/11 PASS
- Monorepo build: 12/12 PASS
- Total tests: 128 pass, 0 fail

## Phase 2 — DB-BACKED DATA-SCOPE (ABAC) — COMPLETE, VERIFIED

Replaced temporary in-memory `membershipRegistry` (empty Map) with DB-backed data-scope (ABAC) authorization for core-service and document-service:

- `packages/shared-db/src/authorization.ts`: `AuthorizationProvider` interface, `InMemoryAuthorizationProvider`, `PostgresAuthorizationProvider` (parameterized SQL, tenant isolation EXISTS clauses, injected query function, no live DB needed), `DbAuthorizationManager` (fails closed: empty set on any lookup error), `BYPASS_ROLES` (Owner/Super Admin + General Manager = company-wide null = all), `createPostgresAuthorizationProvider()` (lazy pg require → null when pg missing → in-memory fallback, service still starts).
- `services/core-service/src/index.ts`: removed `membershipRegistry`/interface `Membership`; async `accessibleProjects`/`accessibleRooms`/`inProjectScope`/`inRoomScope` backed by `dataScope = new DbAuthorizationManager(provider)`; provider = `createPostgresAuthorizationProvider() ?? new InMemoryAuthorizationProvider()`; route handler uses `await inProjectScope(...)`.
- `services/document-service/src/index.ts`: same pattern; `projectIdFromPath` regex `/^\/api\/v1\/document\/files\/([^\/]+)/`.
- `services/core-service/package.json` + `services/document-service/package.json`: added `@enterprise/shared-db: workspace:*` (runtime symlink created by pnpm install).
- `services/core-service/tsconfig.json` + `services/document-service/tsconfig.json`: removed `rootDir: src` (TS6059 fix).
- `packages/shared-db/src/index.ts`: added `export * from './authorization.js';`.
- Fixed `services/document-service/test/data-scope.test.mjs` copy-paste error (was testing core paths); both data-scope test files updated for the async interface.
- Added `packages/shared-db/test/authorization.test.mjs`: 10 unit tests for `PostgresAuthorizationProvider` (parameterized SQL, tenant filter, bypass roles, empty rows) and `DbAuthorizationManager` (fails closed on provider error) — no live DB required.

Security properties verified:
- Deny-by-default: empty membership set = deny-all; no untrusted body/query IDs trusted as auth proof.
- Server-side authorization on every protected project-scoped route (`await inProjectScope(...)` before dispatch).
- Membership verified via authoritative provider (DB-backed when pg available; in-memory fallback otherwise).
- Parameterized SQL ($1, $2) — no string interpolation; tenant_id EXISTS clauses enforce tenant isolation.
- Fail closed on DB outage / provider error.
- No pg installed locally → falls back to in-memory; service still starts; real DB swap requires only injecting a pg Pool query function.

## Phase 1 Closure Audit — Acceptance Criteria (§12) — UPDATED

| # | Criterion | Status | Evidence / Gap |
|---|-----------|--------|----------------|
| 1 | API Gateway routes requests to all 5 services | ✅ PASS | proxy-routes.test.mjs 15/15 |
| 2 | /health and /ready return valid contract on all services | ✅ PASS | All 5 service RBAC tests + gateway m1 |
| 3 | JWT validation rejects invalid/expired tokens | ✅ PASS | RBAC tests → 401 UNAUTHORIZED |
| 4 | RBAC blocks unauthorized roles per endpoint | ✅ PASS | RBAC tests → 403 FORBIDDEN |
| 5 | Data-scope enforced (cross-customer access blocked) | ✅ VERIFIED (logic) | DB-backed ABAC implemented; unit tests verify deny-all, bypass, membership grants, tenant EXISTS clauses. Live PostgreSQL not available locally → DB-level RLS not executed; provider swap path ready. |
| 6 | Rate limiting enforced | ✅ PASS | rate-limit.test.mjs 3/3 |
| 7 | OpenAPI specs published per service | ✅ PASS | openapi.test.mjs 8/8 |
| 8 | Graceful shutdown on SIGTERM | ⚠️ PARTIAL | /shutdown → exit 0 verified; SIGTERM signal path NOT VERIFIED on Windows (POSIX), structured for Linux |
| 9 | Correlation ID propagated | ✅ PASS | correlation-id.test.mjs 2/2 |
| 10 | All infrastructure verified | ❌ NOT VERIFIED | Docker/PostgreSQL/Redis/MinIO not continuously available; verify-infrastructure.mjs offline-capable, exit 0 |

## Blocker Decisions (Owner Input Required — Do Not Implement)

- **CF-02**: Egyptian E-Invoicing Provider (BLOCKER — Legal+Finance)
- **CF-03**: Data Residency Requirements (BLOCKER — Legal+Ops)
- **CF-11**: E-Signature Provider + Law 15/2004 (BLOCKER — Legal+Finance)
- **CF-04**: Audit Log Retention Period (HIGH — Legal+Security)

Provisional: CF-01 (online-only), CF-14 (cost visibility).

## Remaining Open Questions (Owner Engagement)

12 remaining open questions (CF-02 through CF-13 minus CF-01/CF-14 resolved provisionally):
- 3 BLOCKER: CF-02, CF-03, CF-11
- 1 HIGH: CF-04
- 4 MEDIUM: CF-05, CF-06, CF-07, CF-08
- 4 LOW: CF-09, CF-10, CF-12, CF-13

## Approved Unblocked Implementation Tasks

**None remaining.** Phase 1 and Phase 2 are complete and verified. No approved implementation tasks remain unstarted.

## Owner Confirmation Needed

- Final owner confirmation on CF-01 and CF-14 provisional decisions.
- Owner input on CF-02/03/11/04 blocker decisions (blocker domains only; do not block gateway core work).
