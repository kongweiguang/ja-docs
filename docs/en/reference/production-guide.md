<!-- @author kongweiguang -->

# Production guide

Ja supplies runtime and persistence boundaries; the host application remains responsible for identity, credential ownership, network policy, and data retention.

## Tenant scope and credentials

- Resolve and authorize `SessionKey(tenantId, userId, sessionId)` on the server before opening a session or run.
- Scope operation keys to the authorized tenant and user. A client-provided tenant id is not authorization.
- Back `CredentialResolver` with the deployment secret manager. Keep credential values out of `ModelRef`, logs, error responses, and telemetry.
- Use tool guardrails for tenant and business authorization. Review MCP endpoints and skill sources as external configuration inputs.

## Streaming and shutdown

`AgentSseBridge` supports heartbeat, replay by `afterSequence`, and reconnect. Disconnect releases an SSE subscriber but does not abort the background run. Verify ownership before resolving a run handle. The starter `shutdown-timeout` defaults to five seconds; align runtime, HTTP transport, connection pool, and server shutdown deadlines.

## Persistence and release gates

Validate the exact PostgreSQL 16 or MySQL 8.4 version, collation, composite tenant keys, binary attachment columns, and approval/run recovery path used in production. Exercise restart while runs are active and approvals are waiting. The external JDBC test rebuilds its tables and must only use disposable infrastructure.

Before release, run Maven `verify`, Checkstyle, SpotBugs, and dependency Enforcer. Observe active and waiting runs, model latency and tokens, tool outcomes, approval wait time, and run errors. Ja uses allowlisted low-cardinality metric tags; never add tenant ids or arbitrary request data as dimensions.

## Deployment checklist

| Area | Check |
| --- | --- |
| Java | JDK 21+, no preview flags |
| Identity | Server authorizes every tenant-scoped session lookup |
| Secrets | Resolver-backed credentials, redacted logs and telemetry |
| Idempotency | Stable operation keys on retryable writes |
| Approval | Expiry, duplicate decisions, claims, and restart recovery tested |
| SSE | Sequence replay works; disconnect does not cancel a run |
| Database | Production database major version and schema verified |
| Shutdown | Runtime and external resources share bounded deadlines |

[JDBC details](/en/integrations/jdbc-store) · [HITL approval](/en/core/hitl-approval)
