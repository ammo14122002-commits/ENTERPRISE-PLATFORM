# Shared Platform Architecture

## Principles
- Three apps are specialized interfaces over one shared backend platform; no separate DB or identity per app.
- All apps connect via API Gateway with documented, versioned contracts; no direct DB access from frontends.
- Single Identity service manages users/sessions; RBAC + data-scope (ABAC/ownership); RLS where needed; server-side authorization on every request.
- PostgreSQL is primary operational store; object storage for images/files; Redis for cache/queues; audit log for sensitive events.
- Important changes publish documented events via Event Bus/Outbox when adopted (StageApproved, PaymentRecorded, ChangeOrderApproved); no conflicting manual updates.
- Security: prevent IDOR, verify record ownership, rate limiting, input validation, TLS, secrets outside code, sensitive-op logging.
- Files in object storage with metadata/permissions/versions; access via short-lived signed URLs after permission check.
- No inventory/warehouse; Project-Based Purchasing & Expense Tracking tied to project/room/stage.
- Preserve existing services and eight bounded contexts; no re-splitting/folder moves before Architecture Review + owner approval.

## Typical Integration Flow
1. Engineer submits stage approval request with report/photos from Field Operations.
2. Engineering Manager reviews and approves/rejects in Company ERP.
3. Backend records decision, updates stage status, publishes approved event.
4. Customer App shows new status and permitted photos/report.
5. If a financial entitlement arises, finance updates amounts due/paid per approved rules; customer sees what policy permits.