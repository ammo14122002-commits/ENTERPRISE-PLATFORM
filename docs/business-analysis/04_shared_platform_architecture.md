# Shared Platform Architecture

## Principles
- The platform consists of exactly three client applications: Customer App (Android and iOS mobile only), Field Operations App (Android and iOS mobile only), and Company ERP (web only). All three use one shared backend platform, identity system, and database. No standalone Customer or Field Operations web applications are part of the target product scope.
- Mobile platform technology selection is governed by a separate architecture decision. This document defines the target product platforms, not the approved mobile framework or implementation structure.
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