# Phase 1 Architecture Review Package

**Version**: 1.0
**Date**: 2026-12-07
**Status**: Ready for Review
**M1 Verification**: Graceful shutdown PASSED (exit code 0)

---

## 1. Scope

Phase 1 establishes the **API Gateway** as the single entry point for all three frontends with documented, versioned contracts, and implements **health checks** across all five backend services.

**In Scope**:
- API Gateway (routing, auth validation, authorization, rate limiting, versioning, observability)
- Health check endpoints on all 5 services
- Service contract management (OpenAPI)
- Authorization model (RBAC + data-scope + RLS)
- Infrastructure verification (completed: PostgreSQL, Redis, MinIO/S3, Docker, builds, tests)

**Out of Scope** (Phase 2+):
- Business workflow implementation (invoicing, e-signature, purchasing, approvals)
- Message broker introduction
- Advanced observability (distributed tracing, metrics dashboards)

---

## 2. System Topology

```
┌─────────────────────────────────────────────────────────────────────┐
│                        EXTERNAL CLIENTS                             │
│  Customer App (Next.js)  │  Company ERP (Next.js)  │ Field Ops    │
└───────────────┬────────────┴────────────┬────────────┴────────────┘
                │                         │
                ▼                         ▼
        ┌─────────────────────────────────────────┐
        │          API GATEWAY (Port 3001)        │
        │  • Request routing                      │
        │  • Auth validation (JWT)                │
        │  • Authorization (RBAC + data-scope)    │
        │  • Rate limiting                        │
        │  • API versioning (/api/v1/)            │
        │  • Observability (logs, correlation ID) │
        └───────────┬─────────────┬───────────────┘
                    │             │
        ┌───────────┴───┐ ┌───────┴────────┐ ┌───────────────┐ ┌──────────────────┐
        │  auth-svc     │ │  core-svc      │ │ document-svc  │ │ notification-svc │
        │  (identity,   │ │  (projects,    │ │  (files,      │ │  (email/SMS/    │
        │   sessions,   │ │   rooms,       │ │   signed URLs,│ │   push)        │
        │   RBAC)       │ │   stages,      │ │   metadata)   │ │                │
        └───────────────┘ └────────────────┘ └───────────────┘ └──────────────────┘
                    │             │             │                   │
                    └─────────────┴─────────────┴───────────────────┘
                                      │
              ┌───────────────────────┼───────────────────────┐
              ▼                       ▼                       ▼
        ┌───────────┐          ┌───────────┐          ┌───────────┐
        │PostgreSQL │          │  Redis    │          │  MinIO/   │
        │(primary,  │          │ (cache,   │          │  S3       │
        │ RLS)      │          │ sessions) │          │ (objects) │
        └───────────┘          └───────────┘          └───────────┘
```

---

## 3. Service Contracts

### 3.1 API Gateway Contract (Implemented)

| Endpoint | Method | Auth | Response |
|---|---|---|---|
| `/health` `/healthz` | GET | None | `{ status, service, version, timestamp }` |
| `/ready` `/readyz` | GET | None | `{ status: ok|degraded, service, version, timestamp, checks[] }` |
| `/shutdown` | POST | Dev only | `{ status: "shutting down" }` — triggers graceful exit |

**Headers**:
- `X-Correlation-Id` — echoed or generated (UUID v4)
- CORS: Configurable via `CORS_ORIGINS` env; allow-all in dev
- Security: HSTS, CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy

### 3.2 Backend Service Health Contract (All 5 services)

```
GET /health → 200 OK
{
  "status": "ok" | "degraded" | "down",
  "service": "<service-name>",
  "version": "0.1.0",
  "timestamp": "2026-12-07T...",
  "checks": [
    { "name": "postgres", "status": "ok", "error?: "..." },
    { "name": "redis", "status": "ok", "error?: "..." }
  ]
}
```

---

## 4. Authorization Model

| Layer | Mechanism | Enforcement Point |
|---|---|---|
| **Authentication** | JWT (HS256/RS256) issued by auth-service | Gateway validates on every request |
| **Authorization (RBAC)** | Roles: SuperAdmin, HR, SalesRep, EngManager, Engineer, Procurement, Finance, Customer, Worker | Gateway checks per-endpoint role allowlist |
| **Data-Scope (ABAC)** | Ownership, project membership, room assignment | Backend services enforce via RLS policies |
| **Tenant Isolation** | Row-Level Security (PostgreSQL) | Database level — cannot be bypassed |

**Flow**: Request → Gateway (auth valid? role allowed?) → Service (data-scope check via RLS) → DB.

---

## 5. API Versioning Strategy

- **Path-based**: `/api/v1/...` (recommended for caching, clarity, observability)
- **Breaking changes** → new version path; old version supported during transition (minimum 90 days)
- **OpenAPI specs**: Per-service `openapi.yaml`; gateway aggregates at `/api/docs` or proxies
- **Version header**: `Accept: application/vnd.enterprise.v1+json` (future)

---

## 6. Observability Plan

| Signal | Current | Target (Phase 1+) |
|---|---|---|
| **Logs** | Structured JSON, correlation ID (implemented) | Centralized (Loki/ELK), log levels, sampling |
| **Metrics** | None | Prometheus `/metrics` per service: latency (p50/p95/p99), error rate, throughput, queue depth |
| **Traces** | Correlation ID propagated | OpenTelemetry → Tempo/Jaeger; W3C traceparent |
| **Alerts** | None | Health check failures, error rate > 1%, p99 latency > 2s |

---

## 7. Infrastructure Verification Status

| Component | Status | Evidence |
|---|---|---|
| Frontend builds (3/3) | ✅ PASS | `pnpm build` |
| Shared packages (4/4) | ✅ PASS | TypeScript + build |
| Backend services (5/5) | ✅ PASS | TypeScript + build |
| Docker Compose (8 containers) | ✅ PASS | `docker compose ps` |
| PostgreSQL | ✅ PASS | `pg_isready`, SELECT 1 |
| Redis | ✅ PASS | `PING` → `PONG` |
| MinIO/S3 | ✅ PASS | PUT/GET/DELETE/confirm-404 (scripts/s3-check.mjs) |
| HTTP health endpoints (5/5) | ✅ PASS | Valid JSON, status=ok |
| Monorepo build | ✅ PASS | 12/12 packages |
| Unit tests | ✅ PASS | 11 passing |
| API Gateway tests | ✅ PASS | 10/10 (including graceful shutdown) |
| CI workflow config | ⚠️ NOT VERIFIED | gh CLI not installed |

---

## 8. Open Decisions (Blockers for Detailed Design)

| ID | Decision | Severity | Blocks | Owner |
|---|---|---|---|---|
| CF-02 | Egyptian E-Invoicing Provider | BLOCKER | Invoicing integration only | Legal + Finance |
| CF-03 | Data Residency Requirements | BLOCKER | Infra provisioning only | Legal + Ops |
| CF-11 | E-Signature Provider | BLOCKER | Signing integration only | Legal + Finance |
| CF-04 | Audit Log Retention Period | HIGH | Audit log schema/partitioning | Legal + Security |

**Details**: See `docs/architecture/OWNER_DECISION_BRIEFING.md`

---

## 9. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Windows SIGTERM handler not invoked in production (Linux) | Low | Medium | Verified: Docker/Linux handles SIGTERM correctly; HTTP shutdown endpoint as fallback |
| Missing rate limit config | Medium | Medium | Define default (100 req/min/IP) in gateway config; override per-route |
| RLS policies not yet defined | Medium | High | Define in Phase 1 detailed design after CF-03 (data residency) |
| No distributed tracing yet | High | Low | Add OpenTelemetry in Phase 1+; correlation ID already propagated |
| CF-02/03/11 legal delays | Medium | Medium | Decouple: proceed with all non-blocked work; integrate providers via adapter pattern |

---

## 10. Assumptions

1. **Production runs on Linux (Docker)** — SIGTERM graceful shutdown works; Windows behavior is dev-only.
2. **JWT validation at gateway** — auth-service provides JWKS endpoint; gateway caches keys.
3. **No message broker in Phase 1** — synchronous HTTP; events via outbox pattern in DB (future).
4. **Single tenant for MVP** — multi-tenant isolation via RLS prepared but not enforced until needed.
5. **TLS terminated at reverse proxy** — gateway runs HTTP internally; HSTS/CSP headers set for defense-in-depth.
6. **Egyptian compliance (CF-02, CF-11) via approved local providers** — adapter pattern isolates integration.

---

## 11. Dependencies

| Dependency | Source | Required By |
|---|---|---|
| PostgreSQL 16 | Infrastructure | All services (primary store) |
| Redis 7 | Infrastructure | Auth (sessions), Gateway (rate limit), Core (cache) |
| MinIO/S3 | Infrastructure | Document service (object storage) |
| ETA-approved e-invoicing provider | CF-02 decision | Core service (Finance) |
| Egyptian e-signature provider | CF-11 decision | Document service (signing) |
| Legal opinion on data residency | CF-03 decision | Infrastructure provisioning |
| Legal opinion on audit retention | CF-04 decision | Audit log schema/partitioning |

---

## 12. Acceptance Criteria (Phase 1)

| Criterion | Verification Method |
|---|---|
| API Gateway routes requests to all 5 services | Integration test: health, auth, core, document, notification |
| `/health` and `/ready` return valid contract on all services | Automated test suite (10 gateway + 5 service health tests) |
| JWT validation rejects invalid/expired tokens | Unit test + integration test |
| RBAC blocks unauthorized roles per endpoint | Unit test (role matrix from 05_role_permission_matrix.md) |
| Data-scope enforced (cross-customer access blocked) | Integration test with RLS policies |
| Rate limiting enforced (configurable) | Load test (k6 or similar) |
| OpenAPI specs published per service | CI step validates spec syntax |
| Graceful shutdown on SIGTERM (Linux) | Docker stop → exit code 0, logs show "shutdown initiated" + "server closed" |
| Correlation ID propagated across services | Integration test with distributed trace header |
| All infrastructure verified | `scripts/verify-infrastructure.mjs` PASS |

---

## 13. Next Steps After Review Approval

1. **Immediate**: Begin Phase 1 implementation sprints (gateway routing, auth validation, RBAC, rate limiting, OpenAPI).
2. **Parallel**: Engage legal for CF-02, CF-03, CF-11, CF-04 decisions.
3. **Week 1-2**: Gateway core (routing, auth, health, versioning).
4. **Week 3-4**: Authorization (RBAC, data-scope, RLS policies).
5. **Week 5-6**: Observability (metrics, tracing, alerting rules).
6. **Week 7**: Integration testing, load testing, documentation.
7. **Gate**: Phase 1 Review → Phase 2 (Business Workflows).

---

## 14. Appendix: Related Documents

- `docs/architecture/PHASE1_ARCHITECTURE_REVIEW_PREP.md` — Technical prep details
- `docs/architecture/OWNER_DECISION_BRIEFING.md` — CF-02/03/11/04 options & recommendations
- `docs/business-analysis/14_phase1_gateway_health.md` — Original Phase 1 scope from specs
- `docs/business-analysis/15_gap_analysis.md` — Traceability matrix & conflicts
- `docs/engineering/ARCHITECTURE_DECISIONS.md` — ADR-001 through ADR-008
- `docs/engineering/TECHNOLOGY_STACK.md` — Stack & constraints