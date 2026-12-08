# Integration Events & Cross-Department Dependencies

## Published Events (Event Bus/Outbox)
Source: All three specs §shared platform

| Event | Publisher | Consumers | Description |
|---|---|---|---|
| StageApproved | core-service | customer-app, field-operations, finance | Stage status -> Approved; customer sees update; finance updates entitlements |
| PaymentRecorded | core-service | customer-app, company-erp | Collection recorded; customer balance updated |
| ChangeOrderApproved | core-service | customer-app, field-operations, finance | Approved change order; scope/cost/timeline updates |
| StageSubmitted | field-operations | core-service, company-erp | Stage submitted for review (Pending Approval) |
| StageRejected | core-service | field-operations, customer-app | Stage rejected with reason; rework required |
| PurchaseRequested | field-operations | core-service, company-erp (finance/procurement) | Purchase request created |
| InvoiceRecorded | company-erp (finance) | core-service, customer-app | Supplier/customer invoice recorded |
| TicketCreated | customer-app / company-erp | core-service, notification-service | Support ticket created |
| HandoverCompleted | company-erp | customer-app, core-service | Handover accepted; warranty period starts |

## Cross-Department Dependencies
- Sales -> Engineering: Contract -> Project creation + assignment
- Engineering -> Finance: Stage approval -> Financial entitlement updates
- Engineering -> Customer Service: Approved updates -> Customer visibility
- Procurement -> Finance: Purchase request -> Invoice recording + payment
- HR -> All: Employee assignments -> Role/project scoping

## Notification Triggers
Source: 02/03 specs §3
- New assignment (Engineer/Worker)
- Schedule change
- Report comment
- Stage approval/rejection
- Data completion request