# Infrastructure Verification Report

Generated: 2026-12-06T20:58:24.539Z

| Component | Status | Method | Exit | Evidence |
|---|---|---|---|---|
| root package.json + pnpm-workspace.yaml | PASS | fs check | 0 | Valid |
| customer-app build | FAIL | pnpm --filter customer-app build | 1 | > customer-app@0.1.0 build C:\ENTERPRISE-PLATFORM\apps\customer-app > next build    ▲ Next.js 14.2.15     Creating an optimized production build ...  ✓ Compiled successfully    Linting and checking va |
| company-erp build | PASS | pnpm --filter company-erp build | 0 | > company-erp@0.1.0 build C:\ENTERPRISE-PLATFORM\apps\company-erp > next build    ▲ Next.js 14.2.15     Creating an optimized production build ...  ✓ Compiled successfully    Linting and checking vali |
| field-operations build | PASS | pnpm --filter field-operations build | 0 | > field-operations@0.1.0 build C:\ENTERPRISE-PLATFORM\apps\field-operations > next build    ▲ Next.js 14.2.15     Creating an optimized production build ...  ✓ Compiled successfully    Linting and che |
| shared-types build | PASS | pnpm --filter @enterprise/shared-types build | 0 | > @enterprise/shared-types@0.1.0 build C:\ENTERPRISE-PLATFORM\packages\shared-types > tsc -p tsconfig.json |
| shared-types typecheck | PASS | pnpm --filter @enterprise/shared-types typecheck | 0 | > @enterprise/shared-types@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\packages\shared-types > tsc --noEmit |
| shared-config build | PASS | pnpm --filter @enterprise/shared-config build | 0 | > @enterprise/shared-config@0.1.0 build C:\ENTERPRISE-PLATFORM\packages\shared-config > tsc -p tsconfig.json |
| shared-config typecheck | PASS | pnpm --filter @enterprise/shared-config typecheck | 0 | > @enterprise/shared-config@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\packages\shared-config > tsc --noEmit -p tsconfig.json |
| shared-utils build | PASS | pnpm --filter @enterprise/shared-utils build | 0 | > @enterprise/shared-utils@0.1.0 build C:\ENTERPRISE-PLATFORM\packages\shared-utils > tsc -p tsconfig.json |
| shared-utils typecheck | PASS | pnpm --filter @enterprise/shared-utils typecheck | 0 | > @enterprise/shared-utils@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\packages\shared-utils > tsc --noEmit -p tsconfig.json |
| shared-db build | PASS | pnpm --filter @enterprise/shared-db build | 0 | > @enterprise/shared-db@0.1.0 build C:\ENTERPRISE-PLATFORM\packages\shared-db > tsc -p tsconfig.json |
| shared-db typecheck | PASS | pnpm --filter @enterprise/shared-db typecheck | 0 | > @enterprise/shared-db@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\packages\shared-db > tsc --noEmit -p tsconfig.json |
| api-gateway build | PASS | pnpm --filter @enterprise/api-gateway build | 0 | > @enterprise/api-gateway@0.1.0 build C:\ENTERPRISE-PLATFORM\services\api-gateway > tsc -p tsconfig.json |
| api-gateway typecheck | PASS | pnpm --filter @enterprise/api-gateway typecheck | 0 | > @enterprise/api-gateway@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\services\api-gateway > tsc --noEmit -p tsconfig.json |
| auth-service build | PASS | pnpm --filter @enterprise/auth-service build | 0 | > @enterprise/auth-service@0.1.0 build C:\ENTERPRISE-PLATFORM\services\auth-service > tsc -p tsconfig.json |
| auth-service typecheck | PASS | pnpm --filter @enterprise/auth-service typecheck | 0 | > @enterprise/auth-service@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\services\auth-service > tsc --noEmit -p tsconfig.json |
| core-service build | PASS | pnpm --filter @enterprise/core-service build | 0 | > @enterprise/core-service@0.1.0 build C:\ENTERPRISE-PLATFORM\services\core-service > tsc -p tsconfig.json |
| core-service typecheck | PASS | pnpm --filter @enterprise/core-service typecheck | 0 | > @enterprise/core-service@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\services\core-service > tsc --noEmit -p tsconfig.json |
| document-service build | PASS | pnpm --filter @enterprise/document-service build | 0 | > @enterprise/document-service@0.1.0 build C:\ENTERPRISE-PLATFORM\services\document-service > tsc -p tsconfig.json |
| document-service typecheck | PASS | pnpm --filter @enterprise/document-service typecheck | 0 | > @enterprise/document-service@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\services\document-service > tsc --noEmit -p tsconfig.json |
| notification-service build | PASS | pnpm --filter @enterprise/notification-service build | 0 | > @enterprise/notification-service@0.1.0 build C:\ENTERPRISE-PLATFORM\services\notification-service > tsc -p tsconfig.json |
| notification-service typecheck | PASS | pnpm --filter @enterprise/notification-service typecheck | 0 | > @enterprise/notification-service@0.1.0 typecheck C:\ENTERPRISE-PLATFORM\services\notification-service > tsc --noEmit -p tsconfig.json |
| docker compose config | PASS | docker compose config | 0 | name: docker services:   api-gateway:     environment:       PORT: "3001"       SERVICE_NAME: api-gateway     networks:       default: null     build:       context: C:\ENTERPRISE-PLATFORM\services\ap |
| docker postgres | PASS | docker ps | 0 | State=running Health=healthy Status=Up 2 hours (healthy) |
| docker redis | PASS | docker ps | 0 | State=running Health=healthy Status=Up 2 hours (healthy) |
| docker minio | PASS | docker ps | 0 | State=running Health=healthy Status=Up 2 hours (healthy) |
| docker api-gateway | PASS | docker ps | 0 | State=running Health=healthy Status=Up 15 minutes (healthy) |
| docker auth-service | PASS | docker ps | 0 | State=running Health=healthy Status=Up 15 minutes (healthy) |
| docker core-service | PASS | docker ps | 0 | State=running Health=healthy Status=Up 15 minutes (healthy) |
| docker document-service | PASS | docker ps | 0 | State=running Health=healthy Status=Up 16 minutes (healthy) |
| docker notification-service | PASS | docker ps | 0 | State=running Health=healthy Status=Up 16 minutes (healthy) |
| api-gateway /health | PASS | HTTP GET http://localhost:3001/health | 200 | HTTP 200 {"status":"ok","service":"api-gateway","timestamp":"2026-12-06T20:58:07.562Z"} |
| auth-service /health | PASS | HTTP GET http://localhost:4001/health | 200 | HTTP 200 {"status":"ok","service":"auth-service","timestamp":"2026-12-06T20:58:07.745Z"} |
| core-service /health | PASS | HTTP GET http://localhost:4002/health | 200 | HTTP 200 {"status":"ok","service":"core-service","timestamp":"2026-12-06T20:58:07.962Z"} |
| document-service /health | PASS | HTTP GET http://localhost:4004/health | 200 | HTTP 200 {"status":"ok","service":"document-service","timestamp":"2026-12-06T20:58:08.215Z"} |
| notification-service /health | PASS | HTTP GET http://localhost:4005/health | 200 | HTTP 200 {"status":"ok","service":"notification-service","timestamp":"2026-12-06T20:58:08.301Z"} |
| postgres connectivity | PASS | docker exec | 0 | /run/postgresql:5432 - accepting connections |
| redis connectivity | PASS | docker exec | 0 | PONG |
| minio health | FAIL | HTTP GET http://localhost:9000/minio/health/live | 200 | Non-JSON response: |
| pnpm build (monorepo) | PASS | pnpm build | 0 | > enterprise-platform@0.1.0 build C:\ENTERPRISE-PLATFORM > turbo run build      • turbo 2.11.14    • Packages in scope: @enterprise/api-gateway, @enterprise/auth-service, @enterprise/core-service, @en |
| pnpm test | NOT VERIFIED | pnpm test | 0 | > enterprise-platform@0.1.0 test C:\ENTERPRISE-PLATFORM > turbo run test      • turbo 2.11.14    • Packages in scope: @enterprise/api-gateway, @enterprise/auth-service, @enterprise/core-service, @ente |
| CLAUDE.md content | PASS | fs check | 0 | size=646 all keywords present |
| CURRENT_STATUS.md content | PASS | fs check | 0 | size=1035 all keywords present |
| NEXT_ACTION.md content | PASS | fs check | 0 | size=438 all keywords present |
| CI workflow config | PASS | fs check | 0 | All required steps present (config only, not executed on GitHub) |