# Customer Application Analysis

## Purpose
Independent customer-facing app for following the finishing journey from consultation request through delivery, warranty, and maintenance. Simple, premium, customer-scoped data only.

## Users
- Prospect: registers, requests consultation/site visit/quote before contracting.
- Contracted customer: follows unit/project/stages/costs/documents.
- Authorized representative: added only with documented approval and scoped permissions.

## Modules
Public/Lead, Authentication & Profile, Customer Dashboard, My Property & 3D, Room-by-Room Progress, Project Timeline, Cost Transparency, Gallery, Financial Statements, Documents Vault, Support & Communication, Handover, Warranty & Maintenance.

## Key Requirements
- Dedicated native mobile application for Android and iOS only.
- Distributed through Google Play Store and Apple App Store.
- No standalone customer-facing web application or browser-based customer portal.
- The mobile application must use the shared backend APIs, authentication, authorization, and customer data model.
- Arabic/English support with correct RTL/LTR behavior.
- Mobile-compatible 3D viewer (GLB/GLTF) linked to Room IDs, with 2D/image fallback.
- States: not started, in progress, pending approval, approved, delayed, paused, rejected.
- Show source/date/type of last update (planned/actual/approved).
- Accessibility, clear errors, skeleton/loading, and empty states.

## Customer Visibility Rules
- Only units/projects linked to the account or documented delegation.
- No internal management notes, employee evaluations, other customers' data.
- No purchases, supplier prices, or unapproved internal costs; only contract-defined customer-visible cost lines.
- A stage is never "complete" before approval by an approver.
- Every file/image requires separate permission check on download/view.

## Journey
Prospect request -> sales qualification -> quote/contract outside customer scope until granted -> after contract, account linked to unit/project -> 3D model and approved plan visible -> updates appear only after internal submission+approval -> costs/payments per transparency policy -> handover with checklist, open notes, signed minutes, warranty.