# Engineering Standards

## Architecture Rules
- Three independent frontends, one shared backend platform.
- No frontend connects directly to DB; all access via API Gateway with versioned contracts.
- Backend enforces authorization and tenant isolation.
- Services and the eight existing bounded contexts must be preserved unless an Architecture Review and project-owner approval are obtained.
- No service/folder renames or moves without a plan and explicit approval.

## Security
- Prevent IDOR; verify record ownership on every request.
- RBAC plus data-scope policies (ABAC/ownership); RLS where appropriate.
- Rate limiting, input validation, TLS in transit, secrets outside code.
- Audit log for sensitive operations.
- Files in object storage with metadata, permissions, versions; access via short-lived signed URLs after permission check.

## Data
- PostgreSQL is the primary operational datastore.
- Object storage for images/files.
- Redis for appropriate cache/queue use.
- Audit log for sensitive events.
- No warehouse/traditional inventory; use Project-Based Purchasing & Expense Tracking tied to project/room/stage.

## Integration
- Important changes publish documented events via Event Bus/Outbox when that architecture is adopted (e.g. StageApproved, PaymentRecorded, ChangeOrderApproved).
- Applications must not rely on conflicting manual updates.

## Quality
- Small, testable batches with a report of changed files and reasons.
- Add permission and integration tests; include tests preventing cross-user data access.
- No destructive production changes or migrations without rollback plan and approval.

## Testing
- Unit tests use Node test runner.
- Lint/typecheck via `tsc --noEmit`.
- Infrastructure verification via `scripts/verify-infrastructure.mjs`.