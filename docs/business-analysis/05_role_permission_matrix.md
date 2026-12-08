# Role Permission Matrix (High-Level)

| Role | Scope | Key Permissions |
|---|---|---|
| Owner/Super Admin | Company-wide (delegated) | Company settings, role management, high-level approvals, KPIs |
| General Manager | Departments/projects/sales/finance/escalations | Cross-department oversight per permissions |
| Sales Manager/Rep | Assigned leads/customers | Leads, follow-ups, meetings, quotes, contracts, commissions |
| Customer Service | Tickets/communications | Tickets, classification, priority, assignment, SLA, escalation; no unauthorized finance access |
| Engineering Manager | Engineering scope | Project/engineer assignment, report review, stage approve/reject, quality |
| Engineer/Project Manager | Assigned projects/units/rooms | Tasks, drawings, reports, permitted purchases |
| Finance/Accountant | Financial data | Invoices, collections, payments, suppliers, expenses, GL, AR/AP, project cost, P&L, cash flow |
| HR/Operations | HR data | Employee files, skills, assignments, leave, attendance (if adopted) |
| Procurement/Authorized Buyer | Project purchases | Project/room/stage purchase requests, supplier quotes, invoices/receipts, review |
| Customer | Own account only | Project/room/3D progress, approved costs/payments, documents, tickets, handover, warranty |
| Site Supervisor | Assigned site scope | Status updates, notes, photos, execution confirmation |
| Worker/Technician | Assigned tasks only | Task instructions/drawings, status update, photos/notes |
| Authorized Representative | Delegated customer scope | Documented, scoped customer permissions |

## Cross-cutting Rules
- Server-side authorization on every request.
- No self-escalation; unique employee accounts.
- Maker-checker for sensitive operations.
- Audit log for permission/contract/expense/approval changes.