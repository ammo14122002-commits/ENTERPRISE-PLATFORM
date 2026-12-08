# Business Workflows

## WF-01: Lead to Contract
Source: 02_Company_ERP_Specification_AR.docx §3, §6
- New lead -> assign to sales rep -> follow-up/qualification -> quote -> quote approval -> contract.
- Roles: Sales Manager/Rep, General Manager (approval).
- Outcome: customer + property + unit created; project created.

## WF-02: Project Creation & Assignment
Source: 02_Company_ERP_Specification_AR.docx §3, §6
- After contract approval -> register customer/property/unit -> create project -> engineering manager assigns engineer + team -> approve execution plan.
- Roles: Engineering Manager, Engineer/Project Manager.

## WF-03: Stage Execution & Approval
Source: 01/02/03 specs §3-§6
1. Engineer executes checklist.
2. Upload photos, report, notes, measurements.
3. Submit Stage Submission (stage id + version).
4. Status -> Submitted/Pending Approval; not shown to customer as complete.
5. Engineering Manager reviews in ERP: approve / reject / request changes.
6. On approval: status Approved; reflected in Customer App.
7. On rejection: returns with reason/notes; attempt record preserved.
- Roles: Engineer/Site Supervisor (submit), Engineering Manager (approve).

## WF-04: Purchase Request & Financial Review
Source: 02/03 specs §3
- Project-scoped purchase request (material, qty, unit, price, supplier, date, buyer, room/stage, invoice/receipt, reason).
- Approval per defined thresholds; finance records invoice/accrual and payment.
- No inventory balances.
- Roles: Engineer/Procurement (request), Finance (review), Engineering Manager (approval).

## WF-05: Customer Visibility Update
Source: 01 spec §4-§5
- Submitted+approved updates only appear to customer.
- Costs/payments per transparency policy and contract.
- Roles: Backend (event publication), Customer (view).

## WF-06: Handover
Source: 01 spec §3
- Handover checklist, open notes, handover minutes, electronic customer acceptance via approved signing mechanism.
- Roles: Engineering Manager, Customer.

## WF-07: Warranty & Maintenance
Source: 01 spec §3
- Warranty terms/durations/dates; maintenance request; visit/repair history and status.
- Roles: Customer, Customer Service, Engineering.

## WF-08: Customer Service Ticket
Source: 01/02 specs §3
- Create ticket, classify, priority, messages/attachments, status, SLA, escalation, link to project/unit.
- Roles: Customer, Customer Service.

## WF-09: Stage Reopen (Formal)
Source: 03 spec §5
- Approved stage cannot be edited without formal reopen workflow + Audit Log.
- Roles: Engineering Manager, Audit.

## WF-10: Online Connectivity and Operation Retry
Source: 03 spec §3; CF-01 (APPROVED — PROVISIONAL, Online-Only)
- Connectivity validation: every backend-dependent operation requires an active connection and successful backend communication.
- Blocked operations: when connectivity is unavailable, block the operation and display a clear connectivity error; do not report success.
- Clear user feedback: show connectivity status prominently; preserve already-entered content in the active UI session without representing it as a saved draft or queued operation.
- Retry behavior: allow the user to retry after connectivity is restored; confirm the operation's actual server result before showing success.
- Duplicate request prevention: use idempotency keys to protect against duplicate requests caused by retries; these are not an offline queue.
- Online concurrency handling: simultaneous online updates use server-side optimistic concurrency (record versioning/ETag) where justified.
- No offline mode, offline editing, offline queuing, deferred synchronization, or offline conflict resolution.
- Roles: Worker/Engineer, Backend.