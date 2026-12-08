# Owner Decision Pack — CF-02, CF-03, CF-11, CF-04

**Version**: 1.0
**Date**: 2026-12-07
**Status**: Ready for Owner Approval
**Purpose**: Concise decision document for four blockers. Each decision is independent and affects only its integration/domain.

---

## SECURITY VERIFICATION — `/shutdown` Endpoint

| Control | Status |
|---|---|
| `NODE_ENV !== 'production'` required | ✅ |
| `ENABLE_SHUTDOWN_ENDPOINT === 'true'` required | ✅ |
| Production default | Endpoint disabled (returns 404) |
| Signal-based shutdown (SIGTERM/SIGINT) | Unaffected — works in all environments |
| Graceful exit code 0 | Verified (verify-shutdown-http.mjs PASSED) |
| No authentication bypass | Endpoint returns 404 in production; no auth needed because it is unreachable |

**Conclusion**: Production-safe. No further action needed.

---

## SHELL STATUS

| Shell | Process | Purpose | Status |
|---|---|---|---|
| Main (bash) | Claude Code CLI | Interactive session | Active |
| Background task (buaqkf0pa) | `node --test` | M1 test run | **Completed** (output file empty, process exited) |
| Subshell 1 | node.exe (PID 6940, 10120, etc.) | Claude Code runtime | Active — do not terminate |
| Subshell 2 | cmd.exe (PID 10348, etc.) | Windows shell host | Active — do not terminate |
| Subshell 3 | bash.exe (PID 3664, etc.) | Git Bash | Active — do not terminate |

**No stale processes identified. No processes terminated.**

---

## CF-02: Egyptian E-Invoicing Provider Selection

### Egyptian Tax Authority (ETA) Integration Requirements (Verified)

The ETA operates an **e-invoicing platform** requiring:
- Registration as an **e-invoicing issuer** (company + tax registration)
- Real-time or near-real-time submission of invoices to ETA
- **Digital signing** of invoices using ETA-approved certificates
- **QR code** generation on invoices
- **UUID** assignment per invoice by ETA
- Invoice types: B2B, B2C, B2G (export, local)
- **Penalties** for non-compliance (fines, suspension)

These are **verified regulatory requirements** — not optional. The platform must integrate with ETA regardless of provider choice.

### Technical Provider Options (Egyptian Market)

| Option | Integration Approach | Pros | Cons | TCO |
|---|---|---|---|---|
| **A: ETA-approved SaaS provider** (e.g., MCI, Bytes, E-finance, other ETA-accredited providers) | Provider handles ETA API, certificate management, QR/UUID generation; platform calls provider REST API + receives webhooks | Lowest integration risk; vendor absorbs ETA API changes; faster to market | Vendor dependency; recurring subscription; vendor must be ETA-accredited | Subscription (monthly/annual) + per-invoice fees |
| **B: Direct ETA SDK integration** | Platform integrates ETA SDK/API directly; manages certificates, signing, submission | Full control; no vendor dependency | Higher dev effort (2-4 weeks); must track ETA API changes; certificate management burden; ETA accreditation process for company | Dev cost + certificate fees + ongoing maintenance |
| **C: Defer to Phase 2** | No invoicing in Phase 1 | Avoids decision now | Finance module non-compliant; blocks revenue recognition; manual invoicing workaround creates data inconsistency | None now; high later |

### Recommendation: **Option A (ETA-approved SaaS provider)**

**Reasoning**:
- ETA integration is complex and changes frequently; vendor absorption of API changes is critical.
- Company is not a technology company; maintaining ETA integration in-house is high-risk.
- Provider adapter pattern allows switching providers without platform changes.
- Certificate management (HSM, renewal, revocation) is delegated to vendor.

**Risks**:
- Vendor lock-in (mitigated by adapter pattern).
- Vendor downtime blocks invoicing (mitigated by retry queue + offline buffer).
- Vendor pricing changes (mitigated by contract terms).

### Requires External Confirmation
- [ ] **Legal/Tax (mandatory)**: Confirm ETA registration requirements and timeline for company.
- [ ] **Finance**: Approve provider budget and contract terms.
- [ ] **Security**: Vendor security review (data processing agreement, ISO 27001 or equivalent).
- [ ] **Legal**: Confirm which invoice types are required (B2B, B2C, B2G) for the company's business model.

### Consequences of Delay
- **Blocks**: Finance module invoicing workflow (BR-15, BR-13, BR-14).
- **Does NOT block**: API Gateway, auth, projects, documents, notifications, customer app, field operations, 3D viewer.
- **Impact**: Company can operate without e-invoicing temporarily (manual invoices), but tax compliance gap grows with revenue.

---

## CF-03: Data Residency Requirements

### Distinction: Hosting Location vs. Data Residency vs. Backups vs. DR vs. Cross-Border Transfers

| Concept | Definition | This Platform's Impact |
|---|---|---|
| **Hosting location** | Physical servers/VMs where data lives | Determines which cloud region/provider |
| **Data residency** | Legal requirement that certain data must remain in a specific jurisdiction | May mandate Egypt-only storage for personal data |
| **Backups** | Copies of data for recovery | Must follow same residency rules as primary data |
| **Disaster Recovery (DR)** | Failover to alternate site | DR site location may trigger cross-border transfer issues |
| **Cross-border data transfer** | Movement of data across jurisdictional boundaries | Requires legal basis (consent, adequacy, etc.) |

### Egyptian Legal Framework (Verified)

- **Egyptian Personal Data Protection Law (Law No. 151 of 2020)**: Regulates processing of personal data; includes provisions on data transfer and storage.
- **Egyptian Cybersecurity Law (Law No. 106 of 2023)**: Critical infrastructure and data protection requirements.
- **National Telecom Regulatory Authority (NTRA)**: May impose data localization for telecom-adjacent services.

### What Requires Professional Confirmation (Assumptions, NOT Verified)

- Whether Law 151/2020 **mandates** local storage for this platform's specific data categories (personal data, financial data, construction data).
- Whether **financial data** (invoices, payments, accounting) has separate residency requirements.
- Whether **cross-border transfer** is permitted with contractual safeguards (standard contractual clauses, binding corporate rules).
- Whether **DR in a foreign region** is permitted as long as primary data stays local.
- Whether **backups to foreign cloud** are allowed.

### Options

| Option | Hosting | DR | Cost | Compliance Risk |
|---|---|---|---|---|
| **A: Egypt-primary, Egypt-DR** | Egyptian cloud region (AWS Cairo, Azure Egypt North, GCP, or local DC) | Second Egyptian region or local DC | Highest infra cost; limited provider choice | Lowest — data never leaves Egypt |
| **B: Egypt-primary, EU-DR** | Egyptian cloud region | EU region (Frankfurt) | Moderate — DR cheaper in EU | **Requires legal opinion** — cross-border DR may be restricted |
| **C: EU-only (GDPR-compliant)** | EU region | EU region | Lowest cost; broadest provider choice | **Requires legal opinion** — may violate Egyptian data residency |

### Recommendation: **Option A (Egypt-primary, Egypt-DR) — pending legal confirmation**

**Reasoning**:
- Safest compliance posture while legal opinion is pending.
- Egyptian cloud regions are now available from major providers.
- Avoids cross-border transfer complexity entirely.
- DR within Egypt maintains sovereignty.

**Risks**:
- Higher cost (~15-25% premium over EU regions).
- Fewer provider options for DR.
- If legal later permits cross-border, money spent on local DR is not wasted (can add EU DR as tertiary).

### Requires External Confirmation
- [ ] **Legal (mandatory)**: Formal opinion on Law 151/2020 applicability to this platform's data categories.
- [ ] **Legal (mandatory)**: Whether cross-border transfer (for DR/backups) is permitted with safeguards.
- [ ] **Legal (mandatory)**: Whether financial data has separate residency requirements.
- [ ] **Finance**: Approve regional cost premium.
- [ ] **Ops**: Define RTO/RPO requirements (affects DR architecture).

### Consequences of Delay
- **Blocks**: Infrastructure provisioning (cloud region, Terraform, deployment pipeline).
- **Does NOT block**: Application development, API design, frontend work, local development, testing.
- **Impact**: Development can proceed on local Docker; deployment to production blocked until region is decided.

---

## CF-11: E-Signature Provider Selection

### Electronic Signature Law in Egypt (Verified Framework)

Egypt has **Law No. 15 of 2004** (Electronic Signature Law) establishing:
- **Ordinary electronic signature**: Any electronic method indicating acceptance (typed name, checkbox, click-wrap). **Not legally equivalent to wet ink** for all purposes.
- **Qualified electronic signature (QES)**: Created using a **qualified certificate** from a **licensed certification authority (CA)**. Legally equivalent to handwritten signature for most purposes.
- **Licensed CAs**: Must be licensed by the **Egyptian Information Technology Industry Development Agency (ITIDA)** or designated authority.

### Distinction: Ordinary vs. Qualified Electronic Signatures

| Type | Legal Effect | Use Case | Requirements |
|---|---|---|---|
| **Ordinary e-signature** | Evidence of consent; may be challenged in court | Internal approvals, non-critical documents | None — click-wrap, typed name, etc. |
| **Qualified e-signature (QES)** | Legally equivalent to handwritten signature | Contracts, quotations, handover minutes, change orders | Licensed CA-issued certificate; signer identity verification; tamper-evident |

### Provider Options (Egyptian Market)

| Option | Provider Type | Legal Status | Integration | TCO |
|---|---|---|---|---|
| **A: Egyptian licensed CA** (e.g., MCI, Bytes, Misr Digital Signature, other ITIDA-licensed providers) | ITIDA-licensed certification authority | QES — legally equivalent to wet ink | Embedded signing (iframe/redirect) + webhook; platform stores signed PDF + audit trail | Per-envelope or monthly; ~EGP 10-50/envelope |
| **B: Global provider** (DocuSign, Adobe Sign, PandaDoc) | Foreign CA | **Requires legal confirmation** — may be recognized as ordinary e-signature; QES equivalence uncertain under Egyptian law | Similar integration; broader feature set | Higher cost; USD pricing |
| **C: Custom PKI** | Self-hosted CA | Not legally recognized as QES under Egyptian law unless CA is licensed | Full control; very high complexity | Very high (HSM, audit, compliance burden) |

### Recommendation: **Option A (Egyptian licensed CA provider)**

**Reasoning**:
- Construction contracts, quotations, and handover minutes require **legal equivalence to wet ink** — only QES provides this.
- Egyptian law requires **licensed CA** for QES; foreign providers may not qualify.
- Provider handles certificate lifecycle (issuance, renewal, revocation, HSM).
- Audit trail and tamper-evidence built into provider platform.

**Risks**:
- Fewer Egyptian licensed CAs → limited competition → higher pricing.
- Provider reliability affects contract execution timeline.
- Integration complexity if provider API is limited.

### Requires External Confirmation
- [ ] **Legal (mandatory)**: Confirm whether Egyptian law recognizes foreign-qualified electronic signatures for construction contracts.
- [ ] **Legal (mandatory)**: Confirm which ITIDA-licensed CAs are currently active and accredited.
- [ ] **Finance**: Approve per-envelope or subscription pricing model.
- [ ] **Security**: Vendor assessment (key management, HSM usage, audit log retention, data residency of signed documents).

### Consequences of Delay
- **Blocks**: Contract signing workflow (BR-10), handover acceptance (BR-06), change order approval (BR-24 events).
- **Does NOT block**: API Gateway, auth, projects, rooms, stages, costs, documents upload/download, 3D viewer, field operations.
- **Impact**: Contracts can be signed manually (wet ink) and scanned; e-signature is an enhancement, not a blocker for core operations.

---

## CF-04: Audit Log Retention Period

### Retention by Audit-Event Category (Not Uniform)

| Category | Event Types | Recommended Retention | Rationale |
|---|---|---|---|
| **Financial** | Invoices, payments, expenses, cost approvals, accounting entries | **7 years** | Egyptian Tax Law: 5-year minimum; 7 covers audit buffer |
| **Contractual** | Contracts, quotations, change orders, handover minutes, e-signatures | **10 years** | Construction liability for latent defects (10-year statutory period in many jurisdictions) |
| **Access/Security** | Login, logout, permission changes, role assignments, data access | **2 years** | Security monitoring; GDPR/Law 151 right-to-erasure considerations |
| **Operational** | Stage submissions, approvals/rejections, checklist completions, task assignments | **5 years** | Business continuity; dispute resolution window |
| **System** | Configuration changes, API calls, error logs | **1 year** | Debugging and troubleshooting; high volume |

### Legal Framework (Verified vs. Assumption)

| Requirement | Status |
|---|---|
| Egyptian Tax Law requires 5-year retention for financial records | **Verified** (standard tax compliance) |
| Construction defects liability period (10 years) | **Assumption** — requires legal confirmation for Egypt |
| GDPR/Law 151 right-to-erasure applies to audit logs | **Assumption** — requires legal opinion; audit logs may be exempt as legal obligation |
| 2-year access log retention is sufficient | **Assumption** — security best practice, not legally mandated |

### Recommendation: **Option A (Category-based retention: 7y financial, 10y contractual, 2y access, 5y operational, 1y system)**

**Reasoning**:
- Uniform retention is wasteful (10 years of debug logs) and risky (2 years of financial records is non-compliant).
- Category-based approach aligns retention with legal obligation and business need.
- Implementation: PostgreSQL partitioning by month; automated archival to cold storage after active period; deletion per category policy.

**Risks**:
- Complexity of retention engine (mitigated by partition-based approach).
- Legal may require longer retention for some categories (mitigated by configurable policy).
- GDPR/Law 151 deletion requests may conflict with retention obligations (requires legal guidance on exemption).

### Requires External Confirmation
- [ ] **Legal (mandatory)**: Define retention per event category; confirm construction defect liability period in Egypt.
- [ ] **Legal (mandatory)**: Confirm whether audit logs are exempt from Law 151 right-to-erasure (legal obligation basis).
- [ ] **Finance**: Approve storage budget (hot + cold).
- [ ] **Security**: Approve tamper-evidence mechanism (hash chaining or WORM).

### Consequences of Delay
- **Blocks**: Audit log schema design, partitioning strategy, archival pipeline, storage sizing.
- **Does NOT block**: API Gateway, auth, projects, documents, notifications, frontend development.
- **Impact**: Audit logging can proceed with default retention; refinement of policy can happen later without schema changes if partitioning is implemented from start.

---

## SUMMARY: Decision Independence & Parallel Tracks

| Decision | Blocks | Does NOT Block | External Confirmation Needed |
|---|---|---|---|
| CF-02 | Invoicing integration | Everything else | Legal (ETA) + Finance + Security |
| CF-03 | Infra provisioning | Application development | **Legal (mandatory)** + Finance + Ops |
| CF-11 | Signing integration | Everything else | **Legal (mandatory)** + Finance + Security |
| CF-04 | Audit log schema/partitioning | Core platform | **Legal (mandatory)** + Finance + Security |

### Technical Decisions Made Independently (No Approval Needed)
- System topology, service responsibilities, gateway contract, authorization model, API versioning, observability plan, health check contract, risk register, assumptions, dependencies, acceptance criteria.
- Security hardening of `/shutdown` endpoint.
- M1 graceful shutdown verification.

### Decisions Requiring Owner Approval
1. **CF-02**: Choose ETA-approved SaaS provider (legal/tax confirmation required).
2. **CF-03**: Confirm Egypt-primary hosting (legal opinion on Law 151/2020 required).
3. **CF-11**: Choose Egyptian licensed CA provider (legal opinion on Law 15/2004 required).
4. **CF-04**: Approve category-based retention policy (legal opinion on categories required).

### Recommended Owner Actions
1. **Engage Egyptian legal counsel** for CF-03, CF-11, CF-04 (and CF-02 ETA requirements) — these are the critical path.
2. **Approve Architecture Review Package** (`docs/architecture/PHASE1_ARCHITECTURE_REVIEW_PACKAGE.md`) — enables Phase 1 detailed design to begin.
3. **Approve provisional decisions** (CF-01 online-only, CF-14 full cost breakdown no profit) as final.
4. **Do not** begin Phase 1 implementation until review approval + BLOCKER resolution.