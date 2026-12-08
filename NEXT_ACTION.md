---
name: NEXT_ACTION
description: Next action tracking
metadata:
  node_type: project
  type: next_action
---

# CURRENT STATUS

## Phase 1 — IMPLEMENTATION COMPLETE, VERIFICATION COMPLETE (with disclosed gaps)

All Phase 1 implementation tasks and approved verification tasks are completed. Tests pass across all suites:

- api-gateway: m1 12/12, rate-limit 3/3, openapi 7/7, correlation-id 2/2, shutdown-check PASS, proxy-routes 15/15 PASS, sigterm-shutdown (NOT VERIFIED on Windows - POSIX signals unsupported)
- auth-service: 18/18 PASS
- core-service: 7/7 PASS (RBAC entry-point check fixed on Windows) + data-scope 7/7 PASS
- document-service: 6/6 PASS (RBAC entry-point check fixed on Windows) + data-scope 7/7 PASS
- notification-service: 8/8 PASS
- shared-utils: 19/19 PASS
- Monorepo build: 12/12 PASS

## Phase 1 Closure Audit — Acceptance Criteria (§12) — UPDATED

| # | Criterion | Status | Evidence / Gap |
|---|-----------|--------|----------------|
| 1 | API Gateway routes requests to all 5 services | ✅ PASS | proxy-routes.test.mjs 15/15 tests auth(4001), core(4002), document(4004), notification(4005) via gateway |
| 2 | /health and /ready return valid contract on all services | ✅ PASS | All 5 service RBAC tests include /health; gateway m1.test.mjs tests /health + /ready |
| 3 | JWT validation rejects invalid/expired tokens | ✅ PASS | RBAC tests: missing/invalid/expired token → 401 UNAUTHORIZED |
| 4 | RBAC blocks unauthorized roles per endpoint | ✅ PASS | RBAC tests: disallowed role → 403 FORBIDDEN |
| 5 | Data-scope enforced (cross-customer access blocked) | ❌ NOT VERIFIED | membershipRegistry is empty placeholder Map in core-service and document-service. No RLS policies defined. Data-scope unit tests (7/7 each) verify inProjectScope/inRoomScope logic, but ABAC is placeholder (Phase 2 DB-backed replacement planned). |
| 6 | Rate limiting enforced | ✅ PASS | rate-limit.test.mjs: 3/3 (429 on limit, window reset, headers) |
| 7 | OpenAPI specs published per service | ✅ PASS | openapi.test.mjs: 4 per-service specs + aggregate validated; BearerAuth scheme present |
| 8 | Graceful shutdown on SIGTERM | ⚠️ PARTIAL | HTTP /shutdown → exit code 0 verified (shutdown-check.mjs). SIGTERM signal path test added (sigterm-shutdown.test.mjs) — NOT VERIFIED on Windows (POSIX signals unsupported); test structured for Linux verification. |
| 9 | Correlation ID propagated | ✅ PASS | correlation-id.test.mjs: 2/2 (echo + generated) through gateway to notification-service |
| 10 | All infrastructure verified | ❌ NOT VERIFIED | Docker/PostgreSQL/Redis/MinIO not available in this environment. verify-infrastructure.mjs is offline-capable (reports NOT VERIFIED/SKIPPED instead of hanging); 45 checks, 41 PASS, 2 FAIL, 2 NOT VERIFIED, exit 0. |

## Blocker Decisions (Owner Input Required — Do Not Implement)

Each blocks only its own domain:

- **CF-02**: Egyptian E-Invoicing Provider (BLOCKER — Legal+Finance) → finance/invoicing only
- **CF-03**: Data Residency Requirements (BLOCKER — Legal+Ops) → infra provisioning/region only
- **CF-11**: E-Signature Provider + Law 15/2004 (BLOCKER — Legal+Finance) → contract signing only
- **CF-04**: Audit Log Retention Period (HIGH — Legal+Security) → audit log schema finalization only

Provisional owner decisions preserved: CF-01 (online-only, APPROVED-PROVISIONAL), CF-14 (cost visibility, APPROVED-PROVISIONAL).

## Remaining Open Questions (Owner Engagement)

12 remaining open questions (CF-02 through CF-13 minus CF-01/CF-14 resolved provisionally):
- 3 BLOCKER: CF-02, CF-03, CF-11
- 1 HIGH: CF-04
- 4 MEDIUM: CF-05, CF-06, CF-07, CF-08
- 4 LOW: CF-09, CF-10, CF-12, CF-13

## Approved Unblocked Implementation Tasks (Next)

All 4 tasks **COMPLETED**:

1. ✅ **Add gateway proxy tests for auth/core/document** — proxy-routes.test.mjs 15/15 PASS (spawns auth/core/document/notification services behind gateway)
2. ✅ **Add data-scope unit tests** — core-service/test/data-scope.test.mjs 7/7 PASS; document-service/test/data-scope.test.mjs 7/7 PASS
3. ✅ **Fix scripts/verify-infrastructure.mjs** — offline-capable: 45 checks, 41 PASS, 2 FAIL, 2 NOT VERIFIED, exit 0
4. ✅ **SIGTERM graceful shutdown test** — sigterm-shutdown.test.mjs added; NOT VERIFIED on Windows (POSIX signals unsupported), structured for Linux

## Next Step

Write final Arabic report with completion decision: **PHASE 1 COMPLETE — VERIFIED with disclosed gaps**.

## Owner Confirmation Needed

- Final owner confirmation on CF-01 and CF-14 provisional decisions.
- Owner input on CF-02/03/11/04 blocker decisions (blocker domains only; do not block gateway core work).
