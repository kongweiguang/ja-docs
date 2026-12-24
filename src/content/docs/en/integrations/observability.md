---
title: Observability & Tracing
description: 37 low-cardinality Micrometer metrics (including 7 operational metrics), 7 gen_ai.* Observations, and OtelExecutionTraceBridge.
---

<!-- @author kongweiguang -->

```java
ObservabilityMiddleware observability = JaObservability.create(
        meterRegistry, ObservationRegistry.NOOP, JaObservabilityOptions.defaults());

AgentRuntime runtime = Ja.agent()
        .model(model)
        .middleware(observability)
        .operationalMetrics(observability.metrics()) // required for live operational gauges/timers
        .traceBridge(JaObservability.otelTraceBridge())
        .build();
```

- **7 Operational Metrics**: `ja.agent.lease.renew.failures`, `ja.agent.recovery.scan.duration`, `ja.agent.recovery.backlog`, `ja.agent.admission.wait`, `ja.agent.sse.subscriptions.active`, `ja.agent.mcp.sessions.active`, `ja.agent.sandbox.containers.active`.
- **30 Core Event Metrics**: Run/turn, model/token/draft reset, tool/outcome unknown (P1 alert), approval/suspension, budget/cost/loop-guard/output/subrun, and 5 compaction metrics.
- **7 Observations**: `ja.agent.run`, `ja.agent.turn`, `ja.agent.model`, `ja.agent.tool`, `ja.agent.approval`, `ja.agent.suspension`, `ja.agent.compaction`.
