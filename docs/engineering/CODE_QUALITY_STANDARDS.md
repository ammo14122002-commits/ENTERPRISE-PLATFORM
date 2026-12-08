# Code Quality Standards

## TypeScript
- Strict mode enabled; no implicit any.
- Shared types centralized in `@enterprise/shared-types`.
- Lint/typecheck via `tsc --noEmit` per package.

## Testing
- Unit tests use Node test runner (`node --test`).
- Permission and integration tests required for protected resources.
- Cross-user data access tests must exist for tenant-scoped endpoints.

## Build & CI
- `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` must pass.
- Infrastructure verification via `scripts/verify-infrastructure.mjs`.
- GitHub Actions status: NOT VERIFIED (gh CLI not installed in this environment).

## Documentation
- OpenAPI/contracts and ADRs kept current.
- Every screen/function documented and connected to a defined API.