# Owner Decision Briefing — CF-02, CF-03, CF-11, CF-04

**Purpose**: Present options, recommendations, and implications for four decisions blocking detailed system design.
**Status**: All four decisions are **independent** — each affects only its integration/domain. None block core platform work (API Gateway, auth, projects, documents, notifications, 3D viewer, field operations).

---

## CF-02: Egyptian E-Invoicing Provider Selection (BLOCKER — Finance/Invoicing only)

### Context
- Required by **BR-15** (Egyptian e-invoicing compliance, Spec 02 §4).
- Affects: Invoice generation, tax submission, Finance module in Company ERP.
- Does **not** block: Core platform, auth, projects, documents, customer app, field operations.

### Options

| Option | Provider | Status | Notes |
|---|---|---|---|
| A | **ETA-approved SaaS** (e.g., MCI, Bytes, E-finance) | Recommended | Native integration, certified, maintained by vendor |
| B | **Custom integration via ETA SDK** | Possible | Higher dev effort, full control, requires ETA accreditation |
| C | **Defer to Phase 2** | Not recommended | Invoicing is core Finance workflow; deferral creates compliance gap |

### Recommendation: **Option A (ETA-approved SaaS)**
- Lowest integration risk; vendor handles ETA API changes.
- Subscription cost: ~EGP 500-2000/month depending on volume.
- Implementation: ~2-3 weeks (webhook receiver, document signing, status polling).

### Business/Legal/Financial/Security Implications
- **Legal**: Must use ETA-accredited provider; non-compliance = fines.
- **Financial**: Predictable monthly cost vs. unpredictable custom dev maintenance.
- **Security**: Vendor handles certificate management; verify their ISO 27001/SOC2.
- **Architecture**: Add `e-invoicing-service` or extend `core-service` with provider adapter pattern.

### Requires External Confirmation
- [ ] Legal: Confirm ETA accreditation requirements for company.
- [ ] Finance: Approve provider budget and contract terms.
- [ ] Security: Vendor security review (data processing agreement).

---

## CF-03: Data Residency Requirements (BLOCKER — Infrastructure/Deployment only)

### Context
- Affects: PostgreSQL hosting region, MinIO/S3 region, Redis region, backup storage.
- Does **not** block: Application logic, API contracts, frontend development.

### Options

| Option | Region | Rationale |
|---|---|---|
| A | **Egypt (local DC/cloud region)** | Recommended if Egyptian law mandates local data |
| B | **EU (GDPR-compliant, e.g., Frankfurt)** | If cross-border allowed; broader vendor choice |
| C | **Multi-region (primary Egypt, DR EU)** | Highest resilience; highest cost |

### Recommendation: **Option A (Egypt) — pending legal confirmation**
- Simplifies compliance; avoids cross-border transfer complexity.
- Major cloud providers (AWS, Azure, GCP) have Cairo regions; local providers (Etisalat, TE Data) available.
- Cost: ~15-25% premium over EU regions.

### Business/Legal/Financial/Security Implications
- **Legal**: Egyptian Law 151/2020 (Personal Data Protection) may require local storage for personal data. **Requires legal opinion.**
- **Financial**: Premium for local region; DR setup adds 2x infra cost.
- **Security**: Data sovereignty; fewer cross-border transfer mechanisms needed.
- **Architecture**: All infra-as-code (Terraform) parameterized by region; CI/CD deploys to target region.

### Requires External Confirmation
- [ ] **Legal (mandatory)**: Formal opinion on Law 151/2020 applicability to this platform's data categories.
- [ ] Finance: Approve regional cost premium.
- [ ] Ops: Confirm DR/RTO/RPO requirements.

---

## CF-11: E-Signature Provider Selection (BLOCKER — Contracts/Signing only)

### Context
- Required by **BR-10** (Quote/contract templates, versions, e-sign, Spec 02 §3).
- Affects: Contract signing workflow in Company ERP (sales rep → customer → storage).
- Does **not** block: Core platform, auth, projects, documents, customer app, field operations.

### Options

| Option | Provider | Status |
|---|---|---|
| A | **Egyptian approved** (e.g., MCI, Bytes, Misr Digital Signature) | Recommended — local legal validity |
| B | **Global** (DocuSign, Adobe Sign, PandaDoc) | Possible if Egyptian law recognizes foreign qualified signatures |
| C | **Custom PKI** (self-hosted) | Not recommended — high complexity, audit burden |

### Recommendation: **Option A (Egyptian approved provider)**
- Egyptian Electronic Signature Law (No. 15/2004) requires locally licensed CA for full legal equivalence.
- Integration: Embedded signing via iframe or redirect; webhook for completion status.
- Cost: Per-envelope or monthly; ~EGP 10-50/envelope.

### Business/Legal/Financial/Security Implications
- **Legal**: Must use Egyptian-licensed CA for "qualified electronic signature" equivalence to wet ink. **Requires legal opinion.**
- **Financial**: Pay-per-use vs. subscription; volume estimates needed.
- **Security**: Provider handles private keys; verify HSM usage, audit logs.
- **Architecture**: `document-service` owns signing orchestration; stores signed PDF + audit trail.

### Requires External Confirmation
- [ ] **Legal (mandatory)**: Confirm Egyptian e-signature law requirements for construction contracts.
- [ ] Finance: Approve provider and pricing model.
- [ ] Security: Vendor assessment (key management, audit logs, data residency).

---

## CF-04: Audit Log Retention Period (HIGH — System Design)

### Context
- Required by **BR-17** (Audit log for permissions/contracts/expenses/approvals, Spec 02 §5, 03 §5).
- Affects: Storage sizing, partition strategy, compliance reporting, GDPR right-to-erasure interplay.
- Needed **before detailed system design** (data model, indexing, archival).

### Options

| Option | Retention | Rationale |
|---|---|---|
| A | **7 years** (financial/tax standard) | Recommended — matches Egyptian tax law, accounting standards |
| B | **10 years** (conservative) | If contracts/construction have longer liability |
| C | **Configurable per event type** | Most flexible; complex to implement and govern |

### Recommendation: **Option A (7 years default, configurable per category)**
- Egyptian Tax Law: 5 years minimum; 7 covers buffer.
- Construction contracts: 10-year liability for latent defects — consider separate "contract events" category at 10 years.
- Implementation: PostgreSQL partitioning by month; automated archival to cold storage (S3 Glacier equivalent) after 2 years.

### Business/Legal/Financial/Security Implications
- **Legal**: Tax authority audits (5y); contract disputes (10y); GDPR requires deletion when purpose fulfilled — **legal must define "purpose fulfilled" per event type.**
- **Financial**: Hot storage ~7 years × estimated 50M events/year × ~1KB = ~350 GB (compressed). Cold storage negligible cost.
- **Security**: Immutable append-only; tamper-evident via hash chaining or WORM storage.
- **Architecture**: `audit-log` table partitioned; retention policy engine; export API for compliance.

### Requires External Confirmation
- [ ] **Legal (mandatory)**: Define retention per event category (financial, contractual, access, operational) and GDPR deletion triggers.
- [ ] Finance: Approve storage budget.
- [ ] Security: Approve tamper-evidence mechanism.

---

## Summary: Decision Independence & Parallel Tracks

| Decision | Blocks | Can Resolve In Parallel With |
|---|---|---|
| CF-02 | Invoicing integration only | All other work |
| CF-03 | Infra provisioning only | All application development |
| CF-11 | Signing integration only | All other work |
| CF-04 | Audit log schema/partitioning | Core platform, auth, projects, docs |

**Recommendation**: Engage legal for CF-02, CF-03, CF-11 **immediately** (these require external professional opinions). CF-04 can be decided internally with legal input on categories. No decision blocks API Gateway, Auth, Core, Document, Notification services, or frontend development.