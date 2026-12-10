# Constraints & Boundaries

## Explicit Constraints (All Three Specs §shared platform)

| Constraint | Description |
|---|---|
| Target application platforms | Customer App: Android and iOS mobile applications only. Field Operations: Android and iOS mobile applications only. Company ERP: web application only. |
| Mobile distribution | Customer App and Field Operations must be distributable through Google Play Store and Apple App Store. |
| No standalone customer/field web products | Customer App and Field Operations are not separate browser-based web products in the target architecture. |
| No per-app database | All three applications share one backend platform and database. |
| No per-app identity system | Single Identity service shared across all applications. |
| No direct frontend-to-DB | All access via API Gateway. |
| No inventory/warehouse | Company does not store finishing materials; use Project-Based Purchasing & Expense Tracking. |
| Online-only operation (CF-01) | All backend-dependent operations require an active internet connection; no offline mode, offline editing, offline queuing, or offline synchronization. |
| Preserve existing services | Five services + eight bounded contexts maintained; no re-splitting/moves without Architecture Review + approval. |
| No Kafka/RabbitMQ | Without documented need + approval. |
| Mobile framework selection | Pending a separate architecture decision; do not assume or introduce a mobile framework before approval. |
| Stage approval gate | Stage not "complete" before approver approval. |
| Customer cost visibility | Only contract-defined, customer-visible cost lines. |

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

### Target Product Architecture
- Customer App: Android and iOS mobile application only.
- Field Operations: Android and iOS mobile application only.
- Company ERP: web application only.
- All three applications use the shared backend services and API Gateway.
- Mobile framework and implementation technology remain subject to a separate architecture decision.

### Current Repository Implementation
- The repository currently contains three Next.js frontend applications.
- Their current existence does not change the approved target product platforms.
- No existing application directory, source code, or deployment configuration may be deleted, renamed, moved, or repurposed without an explicit migration plan and owner approval.

### Shared Backend
- Five Node.js/TypeScript backend services behind API Gateway.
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