# Data Model Overview (Conceptual)

## Core Entities
- Identity: User, Role, Permission, Session, Delegation
- CRM: Lead, Customer, SalesRepAssignment, Quote, Contract, Commission
- Projects: Project, Property, Unit, Room, Stage, Task, Assignment, Budget, Schedule, ChangeOrder
- Purchasing/Expenses: PurchaseRequest, Supplier, QuoteComparison, Invoice, Receipt, Expense, Approval
- Finance: ChartOfAccounts, CustomerAccount, SupplierAccount, Invoice, Collection, Payment, JournalEntry, GL, AR, AP, ProjectCost, PnL, CashFlow
- Quality/Engineering: StageChecklist, SiteReport, Photo, QualityInspection, ReworkIssue
- Customer Service: Ticket, Message, Attachment, SLA, Escalation
- HR: Employee, Skill, Department, Manager, Assignment, Leave, Attendance (optional)
- Documents/Media: Document, MediaAsset, Version, Permission, AccessLog
- Workflow: Approval, ApprovalRule, Threshold
- Notifications: Notification, Preference, DeliveryLog, Retry
- Audit: AuditLog, Event

## Relationships
- Customer linked to Unit/Project after contract.
- Room linked to 3D model element via Room ID.
- Stage approval drives Customer App visibility and financial entitlements.
- Purchase requests tied to project/room/stage.

## Storage
- PostgreSQL operational data; object storage for files/photos/3D/models; Redis cache/queues.