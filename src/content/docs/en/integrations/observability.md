---
title: Observability & Tracing (ja-agent-observability)
description: 37 low-cardinality Micrometer metrics (including 7 live operational metrics), 7 gen_ai.* Observations, and OtelExecutionTraceBridge across virtual threads and MCP.
---

<!-- @author kongweiguang -->

`ja-agent-observability` turns all 27 `AgentEvent` types and core operational signals into **37 low-cardinality Micrometer metrics** (30 event metrics + 7 live operational metrics), **7 Micrometer `Observation` spans** (with OpenTelemetry `gen_ai.*` semantic conventions), and optional **W3C Trace Context virtual-thread propagation (`OtelExecutionTraceBridge`)**.

## 1. Dependencies & Complete Wiring

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-observability</artifactId>
  <version>0.3.3</version>
</dependency>
```

:::tip[Always wire BOTH `middleware` AND `operationalMetrics`]
In pure Java mode, wiring only `.middleware(obs)` omits the 7 live lease, recovery, admission, SSE, MCP, and sandbox metrics! Create `JaObservability.create(...)` and attach both **`.middleware(observability)`** and **`.operationalMetrics(observability.metrics())`** (Spring Boot and Solon starters wire both plus `OtelExecutionTraceBridge` automatically).
:::

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.observability.JaObservability;
import io.github.kongweiguang.ja.agent.observability.JaObservabilityOptions;
import io.github.kongweiguang.ja.agent.observability.ObservabilityMiddleware;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.observation.ObservationRegistry;

ObservabilityMiddleware observability = JaObservability.create(
        meterRegistry, ObservationRegistry.NOOP, JaObservabilityOptions.defaults());

AgentRuntime runtime = Ja.agent()
        .model(model)
        .middleware(observability)
        .operationalMetrics(observability.metrics())
        .traceBridge(JaObservability.otelTraceBridge())
        .build();
```

## 2. 7 Live Operational Metrics (New in Ja 0.3.3)

| Metric Name | Type | Description |
| --- | --- | --- |
| `ja.agent.lease.renew.failures` | Counter | Lease renewal failure count (alert for DB instability or split-brain risk) |
| `ja.agent.recovery.scan.duration` | Timer | `RunRecoveryScanner` scan latency |
| `ja.agent.recovery.backlog` | Gauge | Recoverable run backlog count |
| `ja.agent.admission.wait` | Timer | Wait time in concurrency admission controller |
| `ja.agent.sse.subscriptions.active` | Gauge | Active SSE subscriptions |
| `ja.agent.mcp.sessions.active` | Gauge | Active remote MCP sessions |
| `ja.agent.sandbox.containers.active` | Gauge | Active Docker sandbox containers |

## 3. 30 Core Event Metrics (All Low-Cardinality Tags)

| Group | Metric Names |
| --- | --- |
| Run & Turn (6) | `ja.agent.run`, `ja.agent.run.duration`, `ja.agent.run.active`, `ja.agent.run.waiting`, `ja.agent.turn`, `ja.agent.turn.duration` |
| Model & Tokens (4) | `ja.agent.model.call`, `ja.agent.model.duration`, `ja.agent.model.tokens`, `ja.agent.draft.reset` |
| Tools & Unknown (4) | `ja.agent.tool.call`, `ja.agent.tool.duration`, `ja.agent.tool.outcome.unknown` (**P1 alert**), `ja.agent.tool.outcome.resolved` |
| HITL & Suspension (6) | `ja.agent.approval.requested`, `ja.agent.approval.resolved`, `ja.agent.approval.wait.duration`, `ja.agent.suspension.opened`, `ja.agent.suspension.resolved`, `ja.agent.suspension.wait.duration` |
| Governance & Sub-runs (5) | `ja.agent.budget.updated`, `ja.agent.budget.cost`, `ja.agent.loop_guard.triggered`, `ja.agent.output.correction`, `ja.agent.subrun` |
| Compaction (5) | `ja.agent.compactions.total`, `ja.agent.compactions.tokens.saved`, `ja.agent.compactions.duration`, `ja.agent.compactions.summary.tokens`, `ja.agent.context.utilization` |

## 4. 7 Micrometer Observations & OTel W3C Propagation

With `tracingEnabled = true`, Ja emits 7 nested Observations: `ja.agent.run`, `ja.agent.turn`, `ja.agent.model`, `ja.agent.tool`, `ja.agent.approval`, `ja.agent.suspension`, and `ja.agent.compaction` (tagged with `gen_ai.*` conventions). `OtelExecutionTraceBridge` restores upstream spans cleanly via `Context.root()` across virtual threads and injects W3C `traceparent` / `tracestate` into remote MCP requests.
