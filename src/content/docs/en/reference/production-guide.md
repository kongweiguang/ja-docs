---
title: Production Guide & Checklist
description: Multi-replica deployment topology for Ja 0.3.4, two-phase drain() graceful shutdown, Nginx SSE config, 6-area launch checklist, and core alert rules.
---

<!-- @author kongweiguang -->

Running Ja 0.3.4 in high-concurrency, multi-tenant, multi-replica production comes down to six pillars: **identity isolation, transactional persistence, SSE proxy config, crash recovery, sandbox boundaries, and metrics alerting**.

## 1. Recommended Production Topology

```mermaid
flowchart TB
    Client["Browser / Mobile / Service<br/>POST /runs (operationKey) · GET /runs/{id}/events (Last-Event-ID)"]
    GW["API Gateway / Nginx / ALB<br/>proxy_buffering off · timeout >= 10m · pass Last-Event-ID"]
    subgraph K8s["Stateless Java 21 Cluster (Pod 1 .. Pod N)"]
        P1["Pod 1: Singleton AgentRuntime + Actuator JaAgentHealthIndicator"]
        P2["Pod 2: Singleton AgentRuntime + autoRecovery=true"]
    end
    DB[("Shared JdbcAgentStore<br/>PostgreSQL 16 / MySQL 8.4 (utf8mb4_0900_bin)")]
    Prom["Prometheus / Grafana<br/>Scrape 37 low-cardinality Micrometer metrics"]

    Client --> GW --> P1 & P2
    P1 & P2 --> DB
    P1 & P2 -. /metrics .-> Prom
```

## 2. Pre-Launch Checklist

### Runtime & Graceful Shutdown
- [ ] **Singleton `AgentRuntime`**: set an explicit `instanceId` (e.g. Pod name) and sensible `shutdownTimeout` (`15s`).
- [ ] **Two-phase graceful drain**: on `SIGTERM`, call `runtime.drain(Duration)` first (state moves to `DRAINING`, Actuator `JaAgentHealthIndicator` pulls the pod from K8s readiness), then close.
- [ ] **Compiler flag `-parameters`**: verify CI builds pass `-parameters`.

### Security & Multi-Tenant Isolation
- [ ] **Server-side `SessionKey` construction**: never trust client-supplied `tenantId` / `userId`.
- [ ] **Zero plaintext secrets**: put only `credentialId` in `ModelRef`; never commit API keys.
- [ ] **High-risk tools**: enforce `requiresApproval = true` and `ReplayPolicy.NEVER`.
- [ ] **Multi-tenant Skills**: use `SkillsExtension.scoped(...)`.
- [ ] **Untrusted code execution**: use `ja-agent-sandbox-docker` (keep `DockerSecurityPolicy` defaults: `network=none`, `--cap-drop=ALL`).

### Storage, Idempotency & Recovery
- [ ] **Enable `ja.agent.store.type: jdbc` with `auto-install-schema: false`** (apply `JdbcAgentSchema.ddlScript(JdbcDialect)` via Flyway/Liquibase).
- [ ] **Split `POST /runs` and `GET /runs/{runId}/events`**; clients reuse `operationKey`, and on **`C0409`** reconcile by original key—never rotate it.
- [ ] **Distinguish `CANCEL_REQUESTED` from `CANCELLED`** (inspect `CancelResult`).
- [ ] **Confirm `autoRecovery` is enabled** (defaults to `true` for JDBC) and establish an `OUTCOME_UNKNOWN` operator SOP.

### Nginx / Gateway SSE Configuration

```nginx
location /runs/ {
    proxy_pass http://ja-backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;          # must disable buffering
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_read_timeout 600s;      # >= ja.agent.sse.max-timeout
    proxy_send_timeout 600s;
}
```

### Core Alerting Metrics (Top 8 of 37)

| Metric | Alert Strategy |
| --- | --- |
| `ja.agent.tool.outcome.unknown` | **P1 (alert when > 0)**: external write side effects awaiting operator reconciliation |
| `ja.agent.lease.renew.failures` | **P1/P2**: lease renewal failures—investigate DB jitter or split-brain risk |
| `ja.agent.recovery.backlog` | Sustained growth indicates unhealthy nodes or DB latency |
| `ja.agent.admission.wait` | Spiking waits indicate need to scale out or tune admission quotas |
| `ja.agent.run{outcome="error"}` | Run error rate spike |
| `ja.agent.model.duration` (P95/P99) | Upstream LLM latency degradation |
| `ja.agent.loop_guard.triggered{action="terminate"}` | Loop guard terminations |
| `ja.agent.compactions.total{trigger="overflow"}` | Elevated Tier-3 overflow compaction frequency |
