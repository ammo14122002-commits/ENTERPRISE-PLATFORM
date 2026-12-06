# ENTERPRISE-PLATFORM

Infrastructure foundation for an enterprise construction/interior-finishing management platform.

## Status
Infrastructure foundation in progress. Frontend apps built; backend skeletons, docker compose, docs, CI added.

## Rules
- Three independent frontends, one shared backend platform.
- No frontend connects directly to DB.
- Backend enforces authorization and tenant isolation.
- No warehouse/traditional inventory management.
- No React Native yet.
- No Kafka/RabbitMQ without documented need+approval.
- Do not implement business workflows yet.

## Next Action
Verify builds, lint, typecheck, tests, docker compose.
