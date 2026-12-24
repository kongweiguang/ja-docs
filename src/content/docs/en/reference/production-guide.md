---
title: Production Guide
description: Production topology, graceful drain(), Nginx SSE tuning, and high-priority alerts for Ja 1.0.
---

<!-- @author kongweiguang -->

```mermaid
flowchart TB
    Client["Clients (POST /runs · GET /runs/{id}/events)"]
    GW["Nginx / ALB (proxy_buffering off · timeout >= 10m)"]
    Pods["Stateless Java 21 Pods (drain() + JaAgentHealthIndicator)"]
    DB[("PostgreSQL 16 / MySQL 8.4 (utf8mb4_0900_bin)")]
    Client --> GW --> Pods --> DB
```

- Set `ja.agent.store.type: jdbc` with `auto-install-schema: false` (run `JdbcAgentSchema.ddlScript(JdbcDialect)` via Flyway/Liquibase).
- Call `runtime.drain(Duration)` on `SIGTERM` before `runtime.close()` (`RUNNING → DRAINING → CLOSING → CLOSED`).
- Split `POST /runs` (idempotent `operationKey`; never switch key on `C0409`) from `GET /runs/{runId}/events`.
- Page P1/P2 on `ja.agent.tool.outcome.unknown > 0` and `ja.agent.lease.renew.failures > 0`; monitor `ja.agent.recovery.backlog` and `ja.agent.admission.wait`.
