# Security & Compliance

## Authorization Model
Source: All three specs §shared platform
- Single Identity service; RBAC + data-scope (ABAC/ownership); RLS where needed.
- Server-side authorization on EVERY request.
- No frontend-only permission hiding.

## Access Control Rules
| Area | Rule | Source |
|---|---|---|
| Customer data | Only own units/projects/delegations | 01 §5 |
| Internal notes | Never visible to customers | 01 §5 |
| Contract prices/profit | Hidden from workers/sales per policy | 02 §5 |
| Stage status | Never "complete" before approval | 01 §5, 03 §4 |
| Files/images | Separate permission check per access | 01 §5 |
| Purchase costs | Minimal info by role; financial approval in ERP | 03 §5 |
| Approved stages | No edit without formal reopen + Audit Log | 03 §5 |

## Security Requirements
- Prevent IDOR (verify record ownership).
- Rate limiting on all endpoints.
- Input validation (server-side).
- TLS in transit.
- Secrets outside code (env/config).
- Audit log for sensitive operations (permission changes, contracts, expenses, approvals).
- Maker-checker separation for sensitive operations.
- No self-escalation; unique accounts per employee.
- Egyptian e-invoicing compliance: review with accountant/tax advisor + approved provider.

## Compliance Notes
- Data residency not specified in source docs.
- GDPR/local privacy not explicitly addressed; needs clarification.
- Audit retention period not specified.
- MFA required for sensitive roles per 02 §3 Identity module.