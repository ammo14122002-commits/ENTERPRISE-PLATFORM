---
name: phase1-implementation-plan
description: Phase 1 implementation task map and progress tracking
metadata:
  type: project
---

# Phase 1 Implementation Plan

## Status: IN PROGRESS

## Authorized & unblocked tasks (do not depend on CF-02/03/11/04)

1. **API Gateway core — routing to all 5 services** (`services/api-gateway/src/index.ts`)
   - Path-based versioning `/api/v1/` → proxy to auth(4001)/core(4002)/document(4004)/notification(4005)
   - Preserve root `/health`, `/healthz`, `/ready`, `/readyz`, `/shutdown` behaviors
   - DONE: skeleton already has health, CORS, security headers, correlation ID, graceful shutdown, 404 envelope
   - TODO: add proxy routing, auth validation (JWT), RBAC, rate limiting, OpenAPI (`/api/docs`, `/api/openapi/<svc>`)

2. **Auth validation (JWT)** — provider-neutral; HS256 via built-in crypto, RS256 via configurable public key/JWKS adapter; dev-mode parse-without-verify toggle

3. **RBAC authorization** — per-route role allowlists from 05_role_permission_matrix.md (13 roles), default allow authenticated

4. **Rate limiting** — fixed window per IP, default 100 req/min, configurable, 429 + Retry-After

5. **OpenAPI service contracts** — per-service specs, gateway aggregate at `/api/docs`, raw at `/api/openapi/<svc>`

6. **Health checks on all 5 services** — skeletons exist; verify `/ready` returns proper contract with checks[]

7. **Run tests, typecheck, build; update CURRENT_STATUS.md / NEXT_ACTION.md**

## Blocked (depend on unresolved owner decisions)

- CF-02 E-Invoicing provider → Finance/invoicing integration only
- CF-03 Data residency → infra provisioning/region only (local Docker dev unaffected)
- CF-11 E-signature → contract signing workflow only
- CF-04 Audit retention → audit log schema finalization only

## Progress

- [x] Read gateway skeleton + all service skeletons + shared packages + architecture docs
- [ ] Implement gateway routing + auth + RBAC + rate limiting + OpenAPI
- [ ] Rebuild dist, run api-gateway tests (m1.test.mjs 12 tests)
- [ ] Typecheck + build all packages/services
- [ ] Update CURRENT_STATUS.md and NEXT_ACTION.md
- [ ] Select next highest-priority unblocked task
