# Constraints & Boundaries

## Explicit Constraints (All Three Specs §shared platform)
| Constraint | Description |
|---|---|
| No per-app database | Three frontends share one backend platform |
| No per-app identity system | Single Identity service |
| No direct frontend-to-DB | All access via API Gateway |
| No inventory/warehouse | Company does not store finishing materials; use Project-Based Purchasing & Expense Tracking |
| Online-only operation (CF-01) | All backend-dependent operations require an active internet connection; no offline mode, offline editing, offline queuing, or offline synchronization |
| Preserve existing services | Five services + eight bounded contexts maintained; no re-splitting/moves without Architecture Review + approval |
| No Kafka/RabbitMQ | Without documented need + approval |
| No React Native | Not yet |
| Stage approval gate | Stage not "complete" before approver approval |
| Customer cost visibility | Only contract-defined, customer-visible cost lines |

## Financial Boundaries
Source: 02 §4
- Separate: contract value, invoices/claims, actual collections, purchases, expenses, payments, actual cost, profit.
- Double-entry accounting; document linkage + change log.
- Purchase order ≠ expense until invoice/accrual + payment per policy.
- Egyptian e-invoicing compliance required (review with tax advisor + approved provider).

## Organizational Boundaries
Source: 02 §5
- Unique account per employee; no self-escalation.
- Workers: only assignments; no contract prices, company accounts, profitability.
- Sales reps: assigned customers per policy; managers see team scope.
- Engineers: assigned units only; engineering managers see department scope.
- Maker-checker for sensitive operations.
- All permission/contract/expense/approval changes in Audit Log.

## Technical Boundaries
- Three Next.js apps (customer, ERP, field) — separate deployments.
- Five Node/TS backend services behind API Gateway.
- Shared packages: types, config, utils, db.
- PostgreSQL 16, Redis 7, MinIO via Docker Compose.
- No service/folder renames or moves without plan + approval.

## Unclear / Needs Clarification
- Data residency requirements.
- Audit retention periods.
- File size limits.
- Virus scanning.
- Report scheduling/frequency/export formats.
- Concurrent user targets.
- Scalability targets.
- GDPR/local privacy compliance.
- Offline sync conflict resolution: RESOLVED by CF-01 (APPROVED — PROVISIONAL) — Online-Only System; no offline mode, editing, queuing, or synchronization. Online concurrency protection (optimistic locking/versioning) still required.
- 3D model size limits.