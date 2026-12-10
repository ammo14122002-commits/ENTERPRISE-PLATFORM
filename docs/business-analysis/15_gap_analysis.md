# Gap Analysis & Requirements Traceability

## Requirements Traceability Matrix

| ID | Description | Source Doc | Section | Category | Department | Role | App/Module | Dependencies | Acceptance Criteria | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| BR-01 | Prospect can request consultation/quote | 01_Customer_Application_Specification_AR.docx | §3 Public/Lead | Functional | Sales | Prospect | Customer App: Public/Lead | None | Form submits, lead created | Confirmed |
| BR-02 | Customer sees only own units/projects | 01_Customer_Application_Specification_AR.docx | §5 | Security | All | Customer | All | Auth, data-scope | Cross-customer access blocked | Confirmed |
| BR-03 | Stage never complete before approval | 01_Customer_Application_Specification_AR.docx | §5 | Business Rule | Engineering | Engineer, Eng Manager | All | Stage approval workflow | Status != Approved until approver acts | Confirmed |
| BR-04 | 3D viewer GLB/GLTF with Room ID links | 01_Customer_Application_Specification_AR.docx | §3 My Property & 3D | Functional | Engineering | Customer | Customer App: My Property | 3D models stored | Room click opens details | Confirmed |
| BR-05 | Cost transparency per room/stage | 01_Customer_Application_Specification_AR.docx | §3 Cost Transparency | Functional | Finance | Customer | Customer App: Cost Transparency | Approved costs only | Agreed costs only shown | Confirmed |
| BR-06 | Handover with electronic acceptance | 01_Customer_Application_Specification_AR.docx | §3 Handover | Functional | Engineering | Customer, Eng Manager | Customer App: Handover | Stage approvals complete | Signed minutes stored | Confirmed |
| BR-07 | Warranty terms + maintenance requests | 01_Customer_Application_Specification_AR.docx | §3 Warranty & Maintenance | Functional | Customer Service | Customer | Customer App: Warranty | Handover complete | Request creates ticket | Confirmed |
| BR-08 | Employee invitations, roles, MFA | 02_Company_ERP_Specification_AR.docx | §3 Identity & Access | Functional | HR | HR/Super Admin | Company ERP: Identity | Auth service | MFA enforced for sensitive roles | Confirmed |
| BR-09 | Lead pipeline with rep attribution | 02_Company_ERP_Specification_AR.docx | §3 CRM & Sales | Functional | Sales | Sales Rep/Manager | Company ERP: CRM | None | Lead -> rep tracked | Confirmed |
| BR-10 | Quote/contract templates, versions, e-sign | 02_Company_ERP_Specification_AR.docx | §3 Quotations & Contracts | Functional | Sales | Sales Rep/Manager | Company ERP: Quotes | Approved provider | Signed contract stored | Confirmed |
| BR-11 | Project creation after contract | 02_Company_ERP_Specification_AR.docx | §3 Projects | Functional | Engineering | Eng Manager | Company ERP: Projects | Contract approved | Project + units + rooms created | Confirmed |
| BR-12 | Stage checklist, photos, quality, approval | 02_Company_ERP_Specification_AR.docx | §3 Engineering & Quality | Functional | Engineering | Engineer, Eng Manager | Company ERP: Engineering | Field ops submission | Approve/reject with reason | Confirmed |
| BR-13 | Project purchasing (no inventory) | 02_Company_ERP_Specification_AR.docx | §3 Project Purchasing | Functional | Procurement | Procurement, Finance | Company ERP: Purchasing | Project/room/stage | Invoice recorded before expense | Confirmed |
| BR-14 | Double-entry accounting, GL/AR/AP | 02_Company_ERP_Specification_AR.docx | §3 Finance & Accounting | Functional | Finance | Finance/Accountant | Company ERP: Finance | Invoices, payments | Balanced entries, audit trail | Confirmed |
| BR-15 | Egyptian e-invoicing compliance | 02_Company_ERP_Specification_AR.docx | §4 | Compliance | Finance | Finance | Company ERP: Finance | Approved provider | Valid e-invoice generated | Requires Clarification |
| BR-16 | Maker-checker for sensitive ops | 02_Company_ERP_Specification_AR.docx | §5 | Security | All | All | All | Workflow engine | Two distinct users required | Confirmed |
| BR-17 | Audit log for permissions/contracts/expenses/approvals | 02_Company_ERP_Specification_AR.docx | §5 | Security | All | All | All | Event bus | Immutable log entries | Confirmed |
| BR-18 | Worker sees only assigned tasks | 03_Field_Operations_Specification_AR.docx | §3, §5 | Security | Field | Worker/Technician | Field Ops: My Work | Task assignment | No access to other tasks | Confirmed |
| BR-19 | Stage submission -> Pending Approval | 03_Field_Operations_Specification_AR.docx | §4 | Business Rule | Engineering | Engineer, Eng Manager | Field Ops: Stage Submission | Checklist+photos+report | Status = Submitted | Confirmed |
| BR-20 | Approved stage immutable without reopen workflow | 03_Field_Operations_Specification_AR.docx | §5 | Business Rule | Engineering | Eng Manager | All | Audit log | Reopen creates audit entry | Confirmed |
| BR-21 | Offline draft save + safe sync | 03_Field_Operations_Specification_AR.docx | §3 Offline Support | Non-Functional | Field | Worker/Engineer | Field Ops: All | Sync engine | No data loss, dedup handled | **Superseded by CF-01 (APPROVED — PROVISIONAL, Online-Only)** — no offline support permitted; online retry/idempotency and online concurrency protection apply |
| BR-22 | Mobile usability, large buttons, Arabic/English localization, and RTL/LTR support for the mobile applications. | 01/03 §6 | Usability | Non-Functional | All | All | Customer App, Field Operations | i18n framework, mobile application architecture | Both mobile applications support Arabic/English localization, RTL/LTR layouts, and mobile-appropriate usability. | Confirmed |
| BR-23 | Signed URLs for file access | All §shared platform | Security | All | All | All | Object storage | Auth check per access | URL expires, permission verified | Confirmed |
| BR-24 | Event publishing: StageApproved, PaymentRecorded, ChangeOrderApproved | All §shared platform | Integration | All | All | All | Event bus | Outbox pattern | Consumers receive events | Confirmed |
| BR-25 | No inventory/warehouse | All §shared platform | Constraint | All | All | All | N/A | N/A | No inventory tables | Confirmed |
| BR-26 | Customer App is a dedicated mobile application for Android and iOS only. | Owner Decision: Approved Product Scope | Platform | All | Customer | Customer App | Mobile application architecture | Customer functionality is delivered through Android and iOS applications; no standalone Customer web product. | Confirmed |
| BR-27 | Field Operations is a dedicated mobile application for Android and iOS only. | Owner Decision: Approved Product Scope | Platform | Engineering | Engineer, Worker/Technician | Field Operations | Mobile application architecture | Field functionality is delivered through Android and iOS applications; no standalone Field Operations web product. | Confirmed |
| BR-28 | Company ERP is a web application only. | Owner Decision: Approved Product Scope | Platform | All | Authorized Employees | Company ERP | Web application architecture | ERP functionality is delivered through the web application only. | Confirmed |
| BR-29 | Customer App and Field Operations must be distributed through Google Play and Apple App Store. | Owner Decision: Approved Product Scope | Distribution | All | Customer, Employee | Customer App, Field Operations | Android and iOS release processes | Both mobile applications have distribution paths through Google Play and Apple App Store. | Confirmed |
| BR-30 | Customer App and Field Operations must not be defined or delivered as standalone web products. | Owner Decision: Approved Product Scope | Architecture Constraint | All | All applicable users | Customer App, Field Operations | Approved product architecture | Product scope and architecture identify both applications as mobile-only products. | Confirmed |
## Cross-Document Conflicts & Ambiguities

| ID | Conflict / Ambiguity | Source References | Impact | Resolution Needed |
|---|---|---|---|---|
| CF-01 | Offline sync conflict resolution not specified | 03 §3 vs 03 §5 (duplicate handling mentioned but not detailed) | Field data integrity | **RESOLVED PROVISIONALLY** — Online-Only System selected; no offline support permitted; offline sync eliminated. Online concurrency protection required. APPROVED — PROVISIONAL. See PROJECT_OWNER_DECISION_REGISTER.md. |
| CF-02 | Egyptian e-invoicing provider not specified | 02 §4 | Finance compliance | Select approved provider; integrate |
| CF-03 | Data residency requirements absent | None | Deployment/legal | Confirm with legal |
| CF-04 | Audit retention period not specified | 02 §5, 03 §5 | Storage/compliance | Define retention policy |
| CF-05 | File size limits not specified | 01/02/03 | Storage/costs | Define limits per type |
| CF-06 | Virus/malware scanning not specified | 01/02/03 §shared files | Security | Decide on scanning approach |
| CF-07 | Report scheduling/frequency/export formats not specified | 02 §3 Reports | BI | Define requirements |
| CF-08 | Concurrent user / scalability targets not specified | None | Architecture | Define capacity targets |
| CF-09 | GDPR/local privacy compliance not addressed | None | Legal | Confirm requirements |
| CF-10 | 3D model size limits not specified | 01 §3 My Property & 3D | Storage/performance | Define limits |
| CF-11 | "Approved provider" for e-signature not named | 02 §3 Quotations & Contracts | Contract execution | Select provider |
| CF-12 | Attendance/leave optional per "business decision" | 02 §3 HR | HR scope | Confirm if needed |
| CF-13 | SMS/WhatsApp push "when official provider linked" | 02 §3 Notifications | Notifications | Select providers |
| CF-14 | Customer-visible cost definition not formalized | 01 §5, 02 §4 | Finance/Customer App | **RESOLVED PROVISIONALLY** — Option 3 (Full Cost Breakdown, No Profit) selected; APPROVED — PROVISIONAL. See PROJECT_OWNER_DECISION_REGISTER.md for full policy. |

## Verified Counts

| Category | Count | Notes |
|---|---:|---|
| Business Requirements (listed unique IDs) | 29 | BR-01 through BR-15, BR-17 through BR-30; BR-16 is missing and requires investigation |
| Functional Requirements | Requires Recalculation | Recalculate after resolving the missing BR-16 and validating all requirement classifications |
| Non-Functional Requirements | Requires Recalculation | Recalculate after validating all requirement classifications |
| Platform Constraints | 5 | BR-26 through BR-30 |
| Workflows | 10 | WF-01 through WF-10 in 07_workflows.md |
| Departments | 7 | Sales, Engineering, Finance, Procurement, HR, Customer Service, Management |
| Roles | 13 | Listed in 05_role_permission_matrix.md |
| Business Rules | Requires Recalculation | Validate classifications against the complete requirements matrix |
| Data Entities | 18 | Listed in 06_data_model_overview.md |
| Integrations (events) | 9 | Listed in 08_integration_events.md |
| Open Questions | 12 | CF-02 through CF-13; CF-01 and CF-14 are provisionally resolved |
| Conflicts/Ambiguities | 14 | CF-01 through CF-14, including provisionally resolved items |

## Traceability Verification

- 29 unique requirement IDs are currently listed in the Requirements Traceability Matrix.
- BR-16 is missing and must be investigated before claiming that the requirements register is complete.
- No duplicate requirement IDs are permitted.
- Categories and statuses must be validated against the complete requirements matrix.
- BR-26 through BR-30 document the approved product platform scope:
  - Customer App: Android and iOS mobile applications only.
  - Field Operations: Android and iOS mobile applications only.
  - Company ERP: Web application only.
  - Customer App and Field Operations are distributed through Google Play and Apple App Store.
  - No standalone Customer or Field Operations web products.
- The mobile application framework remains undecided and requires a separate architecture decision.
- BR-21 is superseded by CF-01 (APPROVED — PROVISIONAL, Online-Only).
- BR-15 remains Requires Clarification.
- CF-01 and CF-14 are provisionally resolved.
- BR-26 through BR-30 are based on the Project Owner's approved product scope decision, not on a claim that these requirements already exist in the original Arabic specification documents.
- Functional, Non-Functional, and Business Rules counts require recalculation after resolving the missing BR-16 and validating classifications.
- Cross-document platform consistency has not yet been verified across all architecture and engineering documents.

## Remaining NOT VERIFIED Items
- Actual GitHub Actions status (gh CLI not available).
- S3/MinIO PUT/GET/DELETE verification (Docker unavailable).
- Formal Architecture Review for gateway implementation.
- e-invoicing provider selection.
- Data residency, retention, privacy decisions.
- Scalability/concurrency targets.