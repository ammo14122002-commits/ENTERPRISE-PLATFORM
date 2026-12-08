# Architecture Decisions

## ADR-001: Three Independent Frontends, One Shared Backend
- Decision: Customer App, Company ERP, Field Operations are separate frontends over a single shared backend platform.
- Rationale: Specialized UX per audience while sharing identity, data, and authorization.
- Consequence: No per-app databases or identity systems.

## ADR-002: No Direct Frontend-to-Database Access
- Decision: All frontend data access goes through the API Gateway with documented, versioned contracts.
- Rationale: Centralized authorization, validation, and tenant isolation.

## ADR-003: PostgreSQL as Primary Operational Store
- Decision: PostgreSQL is the source of truth for operational data; object storage for files; Redis for cache/queues.
- Rationale: Consistency, transactional integrity, and auditability.

## ADR-004: No Warehouse/Inventory Management
- Decision: No inventory/warehouse balances. Use Project-Based Purchasing & Expense Tracking tied to project/room/stage.
- Rationale: Company does not store finishing materials.

## ADR-005: Preserve Existing Services and Bounded Contexts
- Decision: Keep the five services and eight bounded contexts as-is; no re-splitting or folder moves before Architecture Review + approval.
- Rationale: Avoid destabilizing the infrastructure foundation.

## ADR-006: Stage Approval Workflow
- Decision: A stage becomes Approved only after Engineering Manager review; submitted stages are Pending Approval and not shown as complete to customers.
- Rationale: Prevents premature customer visibility; supports audit trail.

## ADR-007: Files via Signed URLs After Permission Check
- Decision: Object storage access only through backend-issued short-lived signed URLs after authorization.
- Rationale: Prevents unauthorized file access.

## ADR-008: No Kafka/RabbitMQ Without Documented Need
- Decision: Do not introduce message brokers without documented need and approval.
- Rationale: Keep infrastructure minimal.