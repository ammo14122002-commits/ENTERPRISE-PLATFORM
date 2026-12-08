# Development Playbook

## Before Changing Code
1. Inspect repository, configs, tests.
2. Do not assume service names, paths, or DBs; extract from code.
3. Do not delete/rename/move existing files without plan + explicit approval.
4. Produce Architecture Review for significant changes.

## Implementation
- Small, testable batches.
- Report changed files and reasons.
- Add permission/integration tests and cross-user access tests.
- No destructive production changes or migrations without rollback plan and approval.

## Verification
- Run `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- Run `node scripts/verify-infrastructure.mjs` for infra health.
- Run `node scripts/s3-check.mjs` when Docker/MinIO is available.
- Mark GitHub Actions NOT VERIFIED unless an actual run is observed.

## Current Verified State
- Unit tests: 11 passing (shared packages + 5 services).
- PostgreSQL SELECT 1 and Redis SET/GET/DELETE verified in prior run.
- Docker daemon currently unavailable; S3 check not runnable.
- gh CLI not installed; GitHub Actions not verified.