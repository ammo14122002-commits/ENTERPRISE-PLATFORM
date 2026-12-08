# Technology Stack

## Runtime & Tooling
- Node.js (LTS), pnpm workspaces, Turborepo
- TypeScript 5.6.x for packages and services
- Next.js 15 (App Router) for three frontend apps
- Node.js `node:test` runner for unit tests

## Frontend Apps
- `apps/customer-app` — Next.js (customer-facing, 3D viewer)
- `apps/company-erp` — Next.js (ERP web)
- `apps/field-operations` — Next.js (mobile-first, PWA candidate)

## Backend Services (Node.js/TypeScript)
- `services/api-gateway`
- `services/auth-service`
- `services/core-service`
- `services/document-service`
- `services/notification-service`

## Shared Packages
- `@enterprise/shared-types`
- `@enterprise/shared-config`
- `@enterprise/shared-utils`
- `@enterprise/shared-db`

## Infrastructure
- PostgreSQL 16 (primary operational datastore)
- Redis 7 (cache/queues as appropriate)
- MinIO (S3-compatible object storage) via Docker Compose
- Docker Compose orchestration under `infrastructure/docker`

## Verification
- `scripts/verify-infrastructure.mjs` — health checks
- `scripts/s3-check.mjs` — S3 PUT/GET/content-match/DELETE/confirm-delete
- `pnpm test` — 11 passing unit tests across packages/services

## Constraints
- No React Native yet.
- No Kafka/RabbitMQ without documented need + approval.
- No warehouse/traditional inventory management.