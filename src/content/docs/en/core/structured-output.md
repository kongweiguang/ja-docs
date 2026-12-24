---
title: Structured Output
description: Decode agent output into Java Records via OutputContracts.forRecord with Draft 2020-12 JSON Schema validation and self-correction.
---

<!-- @author kongweiguang -->

```java
public record IncidentReport(String severity, String summary) {}

OutputContract<IncidentReport> contract =
        OutputContracts.forRecord("incident_report_v1", IncidentReport.class);

AgentRun<IncidentReport> run = session.promptStructured(
        UserMessage.text("Analyze the timeout incident."), contract);
IncidentReport report = run.result().toCompletableFuture().join().value();
```

- **Strategies (`OutputStrategyMode`)**: `AUTO` (default), `NATIVE_JSON_SCHEMA` (not `NATIVE_SCHEMA`), `TOOL_FALLBACK` (`ja_submit_output`).
- **Recovery note**: `session.promptStructured(msg, contract)` supports in-process execution and approval suspend/resume while the same `AgentRuntime` is live. Cross-process or post-restart recovery requires registering the contract with **`AgentRuntime.Builder.outputContract(contract)`**.
