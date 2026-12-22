<!-- @author kongweiguang -->

# Observability & Tracing (`ja-agent-observability`)

`ja-agent-observability` converts all 27 `AgentEvent` types into **30 low-cardinality Micrometer metrics**, **7 nested Micrometer Observations** (with 8 OpenTelemetry `gen_ai.*` semantic attributes), and an optional virtual-thread-safe W3C trace propagation bridge (`OtelExecutionTraceBridge`).

```java
var options = JaObservabilityOptions.builder()
        .metricsEnabled(true)
        .tracingEnabled(true)
        .histogramEnabled(true)
        .allowedProviders(Set.of("openai", "anthropic", "deepseek", "google", "mock"))
        .build();

AgentRuntime runtime = Ja.agent()
        .model(model)
        .middleware(JaObservability.create(meterRegistry, observationRegistry, options))
        .traceBridge(JaObservability.otelTraceBridge())
        .build();
```

- **Cardinality safety**: High-cardinality IDs (`sessionId`, `runId`, `userId`, `tenantId`) are never attached as metric tags; unlisted providers/models/tools collapse to `"other"`.
- **Key alert metrics**: `ja.agent.tool.outcome.unknown`, `ja.agent.run`, `ja.agent.run.active`, `ja.agent.run.waiting`, `ja.agent.model.duration`, `ja.agent.model.tokens`, `ja.agent.loop_guard.triggered`, `ja.agent.compactions.total`.
- **Spring Boot & Solon**: Auto-configured automatically whenever `ja-agent-observability` and a `MeterRegistry` bean are present.
