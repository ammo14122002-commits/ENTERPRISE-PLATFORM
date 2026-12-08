# Mobile Architecture Assessment & Migration Plan

## Executive Summary

**New Requirement**: Two independently installable native mobile applications (Customer App + Field Operations App) for iOS/Android, plus Company ERP as web (Next.js).

**Current State**: Three Next.js web applications sharing one backend platform. Infrastructure foundation verified. Business analysis complete.

**Approved Direction (In Principle)**: **React Native with Expo** is the preferred technology for Customer App and Field Operations App. Company ERP remains Next.js web. This maximizes code reuse (shared TypeScript types, API contracts, business logic) while delivering true native apps with independent store identities.

**Key Principle**: The mobile architecture must **not invalidate, block, or restart previously authorized milestones** (M1 API Gateway, infrastructure foundation, business analysis). Mobile foundation work proceeds in parallel with authorized backend milestones.

---

## 1. Current Architecture Analysis

### 1.1 Existing Applications (3 Next.js Web Apps)

| App | Current Tech | Target Platform | Status |
|-----|--------------|-----------------|--------|
| `apps/customer-app` | Next.js 14 (App Router) | Web (responsive) | Build PASS, skeleton only |
| `apps/company-erp` | Next.js 14 (App Router) | Web | Build PASS, skeleton only |
| `apps/field-operations` | Next.js 14 (App Router) | Web (mobile-first) | Build PASS, skeleton only |

**Decision**: **Do not rename existing web application directories** (`customer-app`, `field-operations`). They remain as separate web products. The mobile apps are new, independent applications (`customer-app-mobile`, `field-operations-mobile`). Renaming web apps adds no architectural value and creates unnecessary churn.

### 1.2 Shared Infrastructure (Verified & Operational)

- **Backend**: 5 services (api-gateway, auth-service, core-service, document-service, notification-service)
- **Database**: PostgreSQL 16 (primary), Redis 7 (cache), MinIO (S3-compatible)
- **Shared Packages**: 4 packages (@enterprise/shared-types, shared-config, shared-utils, shared-db)
- **Build System**: Turborepo + pnpm workspaces
- **Verification**: 12/12 builds PASS, 11 tests PASS, 8 Docker containers healthy

### 1.3 Key Reusable Assets

| Asset | Reusability for React Native | Notes |
|-------|------------------------------|-------|
| `@enterprise/shared-types` | **Full** | Pure TypeScript types, no platform deps |
| `@enterprise/shared-config` | **Full** | Environment config, no platform deps |
| `@enterprise/shared-utils` | **Full** | Pure utility functions, no platform deps |
| `@enterprise/shared-db` | **Partial** | DB connection logic (Node-only), but types reusable |
| API Contracts (OpenAPI) | **Full** | Shared across all clients |
| Business Logic (services) | **Backend-only** | Not duplicated to frontend |

---

## 2. Target Architecture

### 2.1 Application Mapping

```
┌─────────────────────────────────────────────────────────────────┐
│                    ENTERPRISE PLATFORM                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐  │
│   │ Customer App │  │Company ERP   │  │ Field Operations   │  │
│   │  (Mobile)    │  │   (Web)      │  │     (Mobile)       │  │
│   ├──────────────┤  ├──────────────┤  ├────────────────────┤  │
│   │ React Native │  │   Next.js    │  │   React Native     │  │
│   │   + Expo     │  │  (App Router)│  │   + Expo           │  │
│   │              │  │              │  │                    │  │
│   │ iOS + Android│  │   Browser    │  │ iOS + Android      │  │
│   │ App Store    │  │              │  │ Play Store         │  │
│   │ Play Store   │  │              │  │ App Store          │  │
│   └──────┬───────┘  └──────┬───────┘  └─────────┬──────────┘  │
│          │                 │                      │            │
│          └─────────────────┼──────────────────────┘            │
│                            ▼                                   │
│                  ┌───────────────────┐                          │
│                  │   API Gateway     │                          │
│                  │   (Single Entry)  │                          │
│                  └─────────┬─────────┘                          │
│                            ▼                                   │
│         ┌──────────────────┼──────────────────┐                │
│         ▼                  ▼                  ▼                  │
│   ┌────────────┐    ┌────────────┐    ┌────────────┐           │
│   │ Auth Svc   │    │ Core Svc   │    │ Document Svc│           │
│   └────────────┘    └────────────┘    └────────────┘           │
│         ▼                  ▼                  ▼                  │
│   ┌────────────┐    ┌────────────┐    ┌────────────┐           │
│   │Notification│    │PostgreSQL  │    │   MinIO    │           │
│   │   Svc      │    │   + Redis  │    │  (S3)      │           │
│   └────────────┘    └────────────┘    └────────────┘           │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 Monorepo Structure (Proposed)

```
ENTERPRISE-PLATFORM/
├── apps/
│   ├── company-erp/                 # Next.js (Web) — UNCHANGED
│   ├── customer-app/                # Next.js (Web) — UNCHANGED (not renamed)
│   ├── field-operations/            # Next.js (Web) — UNCHANGED (not renamed)
│   ├── customer-app-mobile/         # NEW: React Native + Expo (iOS/Android)
│   └── field-operations-mobile/     # NEW: React Native + Expo (iOS/Android)
├── packages/
│   ├── shared-types/                # UNCHANGED — fully reusable
│   ├── shared-config/               # UNCHANGED — fully reusable
│   ├── shared-utils/                # UNCHANGED — fully reusable
│   ├── shared-db/                   # UNCHANGED — Node-only, types reusable
│   ├── api-client/                  # NEW: Shared typed API client (OpenAPI-generated)
│   ├── mobile-core/                 # NEW: Platform-specific mobile utilities, hooks, SecureStore, Camera, Notifications, i18n
│   └── ui-components/               # NEW (OPTIONAL): Design tokens, platform-agnostic primitives — justified separately
├── services/                        # UNCHANGED — 5 backend services
├── infrastructure/                  # UNCHANGED — Docker Compose
└── docs/                            # UPDATED architecture docs
```

---

## 3. Shared Packages — Defined by Responsibility

| Package | Responsibility | Consumers | Platform Constraint |
|---------|---------------|-----------|---------------------|
| `@enterprise/shared-types` | Pure TypeScript types: DTOs, Enums, validation schemas (Zod) | **All** (Web, Mobile, Backend) | Platform-agnostic |
| `@enterprise/shared-config` | Environment config, constants, `getEnv()` | **All** | Platform-agnostic |
| `@enterprise/shared-utils` | Pure utility functions: `nowIso()`, `slugify()`, `isNonEmpty()` | **All** | Platform-agnostic |
| `@enterprise/shared-db` | Database types, Prisma/Drizzle schemas (Node connection logic backend-only) | Backend, types for Web/Mobile | Node-only runtime |
| `@enterprise/api-client` | **NEW**: Typed API client generated from OpenAPI contracts; TanStack Query integration; unified error handling; idempotency retry logic | **All** (Web + Mobile) | Platform-agnostic runtime |
| `@enterprise/mobile-core` | **NEW**: Platform-specific mobile utilities — SecureStore wrapper, Camera/ImageManipulator hooks, Expo Notifications integration, LocalAuthentication (biometrics), expo-localization (RTL/LTR), connectivity state (online-only per CF-01) | Mobile apps only | **React Native / Expo only** |
| `@enterprise/ui-components` | **NEW (OPTIONAL)**: Design tokens (colors, spacing, typography), platform-agnostic primitive components (Button, Input, Card) using React Native Web compatible patterns. **Justification required separately** — only if design system consistency across 3 apps outweighs maintenance cost. | Web (via React Native Web), Mobile | Platform-agnostic (if adopted) |

**Hard Rule**: Native UI components, React Native hooks, or platform-specific code **must not** go into packages expected to work in Next.js (`shared-types`, `shared-config`, `shared-utils`, `api-client`, `ui-components`). Mobile-specific code lives in `mobile-core` and the mobile apps themselves.

---

## 4. Migration Strategy

### 4.1 Phase 0: Architecture Review & Approval (CURRENT)
- [ ] Present this assessment for final Architecture Review approval
- [ ] Confirm React Native + Expo as approved technology for mobile apps
- [ ] Approve monorepo structure with 2 new mobile apps under `apps/`
- [ ] Approve shared package responsibilities (api-client, mobile-core, optional ui-components)

### 4.2 Phase 1: Mobile Foundation (Parallel with Authorized M1 API Gateway Work)
- [ ] Add React Native + Expo tooling to monorepo (Metro config, TypeScript, ESLint, Prettier)
- [ ] Create `@enterprise/api-client` with generated TypeScript client from OpenAPI contracts
- [ ] Create `@enterprise/mobile-core` for platform-specific mobile utilities
- [ ] Set up EAS (Expo Application Services) for builds
- [ ] **Define proposed** Bundle IDs / Package Names as placeholders (no registration until domain ownership confirmed)

### 4.3 Phase 2: 3D Viewer Proof-of-Concept (Dedicated Milestone)
- [ ] **Before committing to rendering library**: Build PoC with representative GLB/GLTF models on real target devices (iOS + Android, mid-range and high-end)
- [ ] Evaluate: `expo-three` vs `@react-three/fiber` vs native WebGL wrapper
- [ ] Measure: FPS, memory, load time, battery impact
- [ ] Decision gate: Select rendering approach based on PoC data

### 4.4 Phase 3: Customer App Mobile
- [ ] Scaffold `apps/customer-app-mobile` with Expo + TypeScript
- [ ] Implement authentication (SecureStore via `mobile-core`)
- [ ] Integrate `@enterprise/api-client` for all API calls
- [ ] Build core screens: Dashboard, My Property (3D viewer — using PoC-validated approach), Cost Transparency, Documents, Handover
- [ ] Push notifications (Expo Notifications + backend notification-service)
- [ ] Camera/photo uploads for gallery/documents
- [ ] RTL/LTR support, Arabic/English i18n (via `mobile-core`)
- [ ] EAS Build for iOS (App Store) and Android (Play Store)
- [ ] TestFlight / Play Console internal testing

### 4.5 Phase 4: Field Operations Mobile
- [ ] Scaffold `apps/field-operations-mobile` with Expo + TypeScript
- [ ] Authentication + SecureStore (via `mobile-core`)
- [ ] Build core screens: My Work Today, Assigned Projects, Task Details, Room/Stage Execution
- [ ] Photo capture + compression + upload (Camera/ImageManipulator via `mobile-core`)
- [ ] Stage submission workflow (checklist, photos, report, measurements)
- [ ] Connectivity status + blocked operations UI (online-only per CF-01)
- [ ] Idempotency handling for retry (no offline sync per CF-01)
- [ ] Push notifications for assignments/approvals
- [ ] RTL/LTR support, Arabic/English i18n
- [ ] EAS Build for iOS (App Store) and Android (Play Store)

### 4.6 Phase 5: App Store / Play Store Release
- [ ] Production EAS builds, App Store Connect / Play Console submission
- [ ] Privacy Manifest (iOS 17+), Data Safety Section (Play Console)
- [ ] App Review submission and iteration
- [ ] Public release

### 4.7 Web Applications (Unchanged)
- `apps/customer-app` and `apps/field-operations` remain as web products
- Optional: migrate to `@enterprise/api-client` when convenient (no blocking dependency)

---

## 5. Dependencies, Risks & Costs

### 5.1 Technical Dependencies (Versions Determined at Implementation Time)

| Dependency | Purpose | Version Strategy |
|------------|---------|------------------|
| `expo` | React Native framework | **Latest stable Expo SDK** compatible with project's Node.js, React Native, and monorepo versions at implementation time |
| `expo-router` | File-based navigation | Aligned with chosen Expo SDK |
| `expo-secure-store` | Secure token storage | Aligned with chosen Expo SDK |
| `expo-notifications` | Push notifications | Aligned with chosen Expo SDK |
| `expo-camera` | Camera access | Aligned with chosen Expo SDK |
| `expo-image-manipulator` | Photo compression | Aligned with chosen Expo SDK |
| `expo-localization` | RTL/LTR, i18n | Aligned with chosen Expo SDK |
| `expo-local-authentication` | Biometric auth | Aligned with chosen Expo SDK |
| `@tanstack/react-query` | Server state management | Latest compatible |
| `react-hook-form` + `zod` | Form validation | Latest compatible |
| 3D Rendering Library | GLB/GLTF viewer | **Selected after PoC** (expo-three / @react-three/fiber / alternative) |

**Google Play Target API Level**: Determined at implementation time per current Google Play Console requirements (as of 2026-12-07, Target API Level 34 / Android 14 is required for new apps; verify latest at implementation).

### 5.2 Key Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| **3D Viewer Performance on Mobile** | **HIGH** — GLB/GLTF rendering may struggle on lower-end devices | **Dedicated PoC milestone** (Phase 2) with representative models on real device matrix before library selection |
| **App Store Review Delays** | Medium — First submission can take days/weeks | Prepare metadata, privacy policy, test accounts early; TestFlight/internal testing first |
| **Bundle Size** | Medium — Expo adds base overhead | Use Hermes, bundle analysis, consider bare workflow if needed |
| **Push Notification Certificates** | Medium — APNs/FCM setup, backend integration | Set up early; use Expo managed workflow initially |
| **Code Sharing Web/Mobile** | Low-Medium — Different rendering (DOM vs native) | Extract shared logic to platform-agnostic packages; keep UI layer separate |
| **Team Expertise Gap** | Medium — React Native differs from Next.js | Training sprint; pair programming; consult if needed |

### 5.3 Cost Analysis (Mandatory vs Optional, Current Official Pricing)

| Cost Category | Item | Current Official Price (2026-12-07) | Mandatory / Optional | Notes |
|---------------|------|--------------------------------------|---------------------|-------|
| **Apple Distribution** | Apple Developer Program | **$99 USD/year** | **Mandatory** | Required for TestFlight, App Store Connect, certificates, provisioning profiles. Paid to Apple, not Expo. |
| **Google Distribution** | Google Play Console Registration | **$25 USD (one-time)** | **Mandatory** | Required to publish on Play Store. Paid to Google. |
| **EAS Build/Submit** | EAS Free Tier | **$0** | **Optional (Free tier sufficient for start)** | Includes cloud builds, managed credentials, submit. Paid plans ($29-99+/mo) add priority builds, larger quotas, team features. |
| **EAS Build/Submit** | EAS Paid Plans | $29-99+/month | **Optional** | Only if build volume/team size exceeds free tier. |
| **Testing Devices** | Physical iOS + Android device matrix | ~$2,000-5,000 USD | **Mandatory** | Real device testing essential for 3D viewer, camera, biometrics, performance. Minimum: 2 iOS (recent + 1 gen back), 2 Android (Pixel + Samsung). |
| **Crash/Error Reporting** | Sentry / Firebase Crashlytics | Free tier available | **Optional** | Recommended for production visibility. |
| **Analytics** | Expo Analytics / Firebase / Amplitude | Free tier available | **Optional** | Product decision. |
| **In-App Purchases** | RevenueCat / Native IAP | RevenueCat: free tier + % | **Optional** | Only if apps require subscriptions/purchases. |

**Mandatory Minimum First-Year Cost**: ~$124 (Apple $99 + Google $25) + Devices (~$2,000-5,000) = **~$2,124-5,124 USD**

**EAS Paid Plan**: Not mandatory. Free tier supports cloud builds and submit for individuals/small teams.

**Sources**: Apple Developer Program (developer.apple.com), Google Play Console (play.google.com/console), EAS Pricing (expo.dev/eas/pricing) — verify at implementation time.

---

## 6. App Store Requirements Checklist (Reference)

### 6.1 Apple App Store (iOS)
- Apple Developer Program enrollment ($99/year)
- **Proposed** Bundle IDs: `com.enterprise.customer`, `com.enterprise.fieldops` (placeholders — do not register until domain ownership confirmed)
- App Icons: 1024x1024 (App Store), multiple sizes for device
- Launch Screens / Splash Screens
- Privacy Policy URL (required, Arabic + English)
- App Store Connect metadata (descriptions, keywords, screenshots)
- TestFlight beta testing (internal + external)
- App Review submission (allow 1-2 weeks for first approval)
- Privacy Manifest (iOS 17+) — declare data collection
- Export Compliance (if using encryption)

### 6.2 Google Play Store (Android)
- Google Play Console account ($25 one-time)
- **Proposed** Package Names: `com.enterprise.customer`, `com.enterprise.fieldops` (placeholders — do not register until domain ownership confirmed)
- App Icons: 512x512 (Play Store), adaptive icons
- Feature Graphic (1024x500)
- Privacy Policy URL (required, Arabic + English)
- Play Console metadata (descriptions, screenshots, ratings)
- Internal/Closed/Open Testing tracks
- Target API Level per current Google Play requirements (verify at implementation)
- Data Safety Section (Play Console)
- App Signing by Google Play (recommended)

### 6.3 Shared Requirements
- Deep Linking / Universal Links (`customer://`, `fieldops://`)
- Push Notification Certificates (APNs .p8, FCM server key)
- Analytics / Crash Reporting (decide: Expo/Sentry/Firebase)
- Terms of Service + Privacy Policy (Arabic + English)
- Accessibility Audit (VoiceOver/TalkBack)

---

## 7. Engineering Effort Estimate (Not a Guaranteed Delivery Date)

### Assumptions
- **Sprint Duration**: 2 weeks
- **Team Size**: 2 mobile engineers (can work in parallel on Customer and Field Operations apps)
- **Parallel Capacity**: Customer App Mobile and Field Operations Mobile developed concurrently after shared foundation complete
- **Exclusions**: Backend service development (separate track), web app feature development, 3D model content creation, App Store review time, legal/compliance review time

### Effort Breakdown (Engineering Sprints)

| Phase | Work | Engineering Sprints (2-week) | Calendar Duration (Parallel) |
|-------|------|------------------------------|------------------------------|
| **1** | Mobile Foundation (Expo, Metro, EAS, api-client, mobile-core) | 2-3 sprints | 4-6 weeks |
| **2** | **3D Viewer PoC** (representative models, real devices, library selection) | **1-2 sprints** | **2-4 weeks** (blocking Customer App 3D) |
| **3** | Customer App Mobile (auth, screens, 3D viewer, notifications, camera, i18n, builds) | 4-5 sprints | 8-10 weeks (overlaps with Phase 4) |
| **4** | Field Operations Mobile (auth, screens, camera/upload, stage workflow, connectivity, notifications, i18n, builds) | 4-5 sprints | 8-10 weeks (overlaps with Phase 3) |
| **5** | App Store / Play Store Release (production builds, review iteration, public release) | 1-2 sprints | 2-4 weeks |

### Summary
- **Total Engineering Sprints**: ~12-17 sprints (2 engineers × sprints)
- **Calendar Duration (with parallelism)**: ~14-20 weeks (~3.5-5 months)
- **Previous "8-12 sprints"** referred to calendar sprints with 2-engineer parallelism; this breakdown separates engineering effort from calendar time.
- **Not a commitment**: Actual duration depends on team velocity, PoC outcomes, App Store review cycles, and external dependencies.

---

## 8. Reconciled Roadmap

| Milestone | Status | Notes |
|-----------|--------|-------|
| **M0: Infrastructure Foundation** | ✅ **VERIFIED** | Complete — 12/12 builds, 11 tests, 8 containers healthy |
| **M0.5: Business Analysis** | ✅ **COMPLETE** | 16 docs, 25 reqs, 10 workflows, 14 conflicts |
| **M1: API Gateway + Health Checks** | ✅ **AUTHORIZED** | **Already approved — proceeds independently, not blocked by mobile** |
| **M1a: Mobile Foundation** | ⏳ **PENDING ARCHITECTURE REVIEW** | New — runs in parallel with M1 backend |
| **M2: Auth Service** | 🔒 **BLOCKED** | Depends on M1 completion; mobile auth extensions in M1a |
| **M3: Core Service** | 🔒 **BLOCKED** | Unchanged |
| **M4: Document Service** | 🔒 **BLOCKED** | Mobile upload endpoints added in M1a/M3-M4 |
| **M5: Notification Service** | 🔒 **BLOCKED** | Push notification backend for mobile |
| **M3D-PoC: 3D Viewer Proof-of-Concept** | ⏳ **PENDING** | New dedicated milestone before Customer App 3D |
| **Customer App Mobile** | ⏳ **PENDING** | After M1a + M3D-PoC |
| **Field Operations Mobile** | ⏳ **PENDING** | After M1a (parallel with Customer) |
| **App Store / Play Store Release** | ⏳ **PENDING** | Final phase |

**Key Principle**: M1 API Gateway work continues uninterrupted. Mobile foundation (M1a) runs in parallel. CF-02, CF-03, CF-11 remain blockers **only for their dependent integrations** (e-invoicing, data residency, e-signature) — they do **not** block mobile foundation, 3D PoC, or app scaffold work.

---

## 9. Policy Confirmations (Unchanged)

- **CF-01 (Online-Only)**: **APPROVED — PROVISIONAL**. Mobile apps enforce online-only: no offline drafts, no offline editing, no synchronization. Connectivity status UI blocks operations when offline. Idempotency retry on reconnect.
- **CF-02 (E-Invoicing Provider)**: **BLOCKER** — blocks invoicing integration only.
- **CF-03 (Data Residency)**: **BLOCKER** — blocks infrastructure/data placement decisions only.
- **CF-11 (E-Signature Provider)**: **BLOCKER** — blocks signing integration only.
- **CF-04 (Audit Log Retention)**: **HIGH** — required before detailed system design.

---

## 10. Owner Decisions — Summary for Final Approval

### ✅ Approved Direction (In Principle — Confirmed)
1. **Technology**: React Native with Expo for Customer App Mobile and Field Operations App Mobile. Company ERP remains Next.js web.
2. **Backend**: Single shared backend, API Gateway, services, database — no changes, no duplication.
3. **Code Reuse**: Maximize via `@enterprise/shared-types`, `shared-config`, `shared-utils`, `api-client` (platform-agnostic). Mobile-specific code in `mobile-core` only.
4. **CF-01 Online-Only Policy**: Enforced in mobile apps — no offline mode.

### 📋 Proposed Details (Require Confirmation)
| # | Decision | Proposed Detail |
|---|----------|-----------------|
| 1 | **Monorepo Structure** | Add `customer-app-mobile` and `field-operations-mobile` under `apps/`. **Do not rename** existing `customer-app` or `field-operations` web apps. |
| 2 | **Shared Packages** | Create `api-client` (OpenAPI-generated, platform-agnostic), `mobile-core` (React Native/Expo only). `ui-components` **optional** — justify separately. |
| 3 | **Bundle IDs / Package Names** | **Proposed placeholders only**: `com.enterprise.customer`, `com.enterprise.fieldops` (iOS + Android). **Do not register** until company domain ownership confirmed. |
| 4 | **EAS Build/Release** | Use Expo Application Services (EAS) for cloud builds and store submission. Free tier to start. |
| 5 | **Expo SDK / Android API** | Latest stable versions compatible with project stack at implementation time. Verify Google Play requirements at that time. |
| 6 | **3D Viewer PoC** | Dedicated milestone with representative GLB/GLTF models on real target devices before library selection. |

### ❓ Unresolved Owner Decisions (Required Before Implementation)
| # | Decision | Blocking |
|---|----------|----------|
| 1 | **Final Architecture Review Approval** | All mobile work |
| 2 | **CF-02: E-Invoicing Provider** | Invoicing integration (not mobile foundation) |
| 3 | **CF-03: Data Residency Requirements** | Infrastructure placement (not mobile foundation) |
| 4 | **CF-11: E-Signature Provider** | Signing integration (not mobile foundation) |
| 5 | **CF-04: Audit Log Retention Period** | Detailed system design |
| 6 | **Final Confirmation: CF-01 Online-Only** | Mobile connectivity handling |
| 7 | **Final Confirmation: CF-14 Full Cost Breakdown No Profit** | Cost transparency screens |
| 8 | **Company Domain Ownership** | Bundle ID / Package Name registration |
| 9 | **Optional: Shared UI Package (`ui-components`)** | Only if design system consistency justified |

---

## 11. Next Steps

1. **Immediate**: Owner reviews this document and provides explicit final approval on **Approved Direction** items and **Proposed Details** items 1-6.
2. **Upon Approval**: Begin M1a Mobile Foundation in parallel with authorized M1 API Gateway work.
3. **Before 3D Viewer Implementation**: Complete M3D-PoC milestone.
4. **Before Store Submission**: Resolve domain ownership, register Bundle IDs, finalize Apple/Google accounts.
5. **Continuous**: CF-02, CF-03, CF-11, CF-04 resolved on their own tracks — do not block mobile foundation.

---

*Document Version: 2.0*  
*Date: 2026-12-07*  
*Status: REVISED — Pending Final Architecture Review Approval*