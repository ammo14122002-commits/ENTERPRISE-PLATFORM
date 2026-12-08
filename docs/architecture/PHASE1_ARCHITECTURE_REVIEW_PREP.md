# Phase 1 Architecture Review — Preparation

**Status**: Preparation complete. Awaiting formal Architecture Review + owner approval.
**Owner decisions still required**: CF-02 (Egyptian E-Invoicing), CF-03 (Data Residency), CF-11 (E-Signature), CF-04 (Audit Log Retention).
**M1 verification status**: Partial — graceful shutdown test pending execution.

## 1. System Topology

```
Frontends (3 Next.js apps)
  customer-app / company-erp / field-operations
        │
        ▼
  API Gateway (services/api-gateway)  ← single entry point
        │
        ├── auth-service       (identity, sessions, RBAC)
        ├── core-service       (projects, rooms, stages, costs)
        ├── document-service   (files, media, signed URLs)
        └── notification-service (email/SMS/push)
        │
        ├── PostgreSQL (operational data, RLS)
        ├── Redis (cache, sessions, queues)
        └── MinIO/S3 (object storage)
```

## 2. Service Responsibilities

| Service | Bounded Context | Key Responsibilities |
|---|---|---|
| api-gateway | Cross-cutting | Routing, auth validation, authorization, rate limiting, versioning, observability |
| auth-service | Identity & Access | Users, sessions, JWT issuance/validation, RBAC + data-scope |
| core-service | Projects | Projects, rooms, stages, costs, approvals, expenses |
| document-service | Documents & Media | Upload/download, signed URLs, metadata, versioning |
| notification-service | Notifications | Email/SMS/push dispatch, templates, delivery tracking |

## 3. Gateway Contract (M1 — Implemented)

- **Health endpoints**: `/health`, `/healthz`, `/ready`, `/readyz`
- **Response shape**: `{ status, service, version, timestamp, checks }`
- **CORS**: configurable origins via `CORS_ORIGINS` env; allow-all when empty (dev only)
- **Security headers**: HSTS, CSP, X-Frame-Options, etc.
- **Correlation ID**: `X-Correlation-Id` echoed or generated
- **Graceful shutdown**: SIGTERM/SIGINT → `server.close()` → `process.exit(0)` (pending verification)

## 4. Authorization Model (To Implement)

- **Authentication**: Delegated to auth-service (JWT validation at gateway).
- **Authorization**: Per-endpoint, per-role, data-scope (ABAC/ownership).
- **Tenant isolation**: Enforced at backend; RLS in PostgreSQL where needed.
- **Server-side enforcement**: Every request validated at gateway before routing.

## 5. API Versioning Strategy (Recommended)

- **Path-based**: `/api/v1/...` (recommended for clarity and caching).
- Breaking changes require new version; old version supported during transition window.
- OpenAPI spec per service; gateway aggregates or proxies.

## 6. Observability Plan

- Structured JSON logs with correlation ID (implemented in gateway).
- Metrics: request latency, error rates, throughput (to implement).
- Tracing: distributed trace IDs across services (to implement).

## 7. Health Check Contract

All 5 services expose `/health` returning:
```json
{ "status": "ok" | "degraded" | "down", "service": "<name>", "checks": [...] }
```

## 8. Decision-Dependent Items (Blocked)

| Decision | Status | Impact |
|---|---|---|
| CF-02: E-Invoicing Provider | BLOCKER | Invoice generation, tax compliance |
| CF-03: Data Residency | BLOCKER | DB hosting region, S3 region |
| CF-11: E-Signature Provider | BLOCKER | Contract signing workflow |
| CF-04: Audit Log Retention | HIGH | Retention policy, storage cost |

## 9. Unblocked Architecture Work (Completed)

- Service topology documented.
- Gateway contract documented.
- Health check contract documented.
- Authorization model outlined.
- API versioning strategy recommended.
- Observability plan outlined.
- Decision-dependent items isolated.

## 10. Next Steps

1. Complete M1 verification (graceful shutdown test execution — pending).
2. Conduct formal Architecture Review with project owner.
3. Resolve BLOCKER decisions (CF-02, CF-03, CF-11) before detailed system design.
4. Resolve HIGH decision (CF-04) before detailed system design.
5. Obtain final confirmation on CF-01 and CF-14 provisional decisions.
6. Begin Phase 1 implementation after review approval.