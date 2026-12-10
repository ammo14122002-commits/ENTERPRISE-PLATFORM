# Field Operations Analysis

## Purpose
Dedicated mobile application for Android and iOS only, serving engineers, supervisors, workers, and technicians on site. Distributed through Google Play Store and Apple App Store.

Supports daily execution, documentation, assignments, reports, and approval requests.

This application is not a mini-ERP. No standalone Field Operations web application is part of the target product scope.

## Users & Limits
- Engineer: assigned projects/units, rooms/stages, tasks/reports per delegation, photos, stage approval request.
- Site Supervisor: site assignments, status updates, notes, photos, execution confirmation within scope.
- Worker/Technician: only assigned tasks, instructions/drawings, task status updates, photos/notes.
-- Engineering Manager: reviews, approves, rejects, or requests changes through the Company ERP web application; approval authority is governed by permissions.

## Modules
My Work Today, Assigned Projects, Task Details, Room & Stage Execution, Photo & Report Capture, Stage Submission, Purchase Request, Issues & Rework, Notifications, Connectivity Status and Blocked Operations.

## Stage Approval Cycle
1. Execute required checklist.
2. Upload photos, report, notes, measurements.
3. Submit Stage Submission with stage id + version.
4. Status becomes Submitted/Pending Approval; not shown to customer as complete.
5. Engineering Manager reviews in ERP: approve / reject / request changes.
6. On approval only: status Approved, reflected in Customer App.
7. On rejection: returns with reason/notes; attempt record preserved.

## Security & Data Limits
- Workers see only assigned tasks/units, not all company projects.
- No contract prices, profit margins, customer statements, salaries.
- Purchase requests show minimal cost info by role; financial approval in ERP.
- Every photo upload/drawing download verified against project/task permission in backend.
- No editing approved stage without formal reopen workflow + Audit Log.
- Record who uploaded what and when; handle duplicate submission on retry (idempotency), not via offline sync.

## UX
- Mobile-only application for Android and iOS; large clear buttons, minimal steps, Arabic/English.
- Works on weak connectivity; clear online operation/retry status; no false completion before server confirmation.
- Image compression without losing documentation value; retain original when needed.
- Capture time/user/project context; do not rely on device data alone as approval evidence.
- Statuses: Assigned, In Progress, Blocked, Submitted, Changes Requested, Approved, Rejected.
- Supports clear connectivity status and retry behavior on weak networks. All protected operations require server confirmation; no offline drafts, offline editing, or offline synchronization.