<!-- @author kongweiguang -->

# Typed structured output

Use `OutputContracts.forRecord(...)` to turn a Java Record directly into a strict Draft 2020-12 JSON Schema contract with automatic validation and bounded self-correction:

```java
public record IncidentReport(String severity, String summary) {}

OutputContract<IncidentReport> contract =
        OutputContracts.forRecord("incident_report_v1", IncidentReport.class);

StructuredAgentRun<IncidentReport> run = session.promptStructured(
        UserMessage.text("Analyze why checkout timed out."), contract);
IncidentReport report = run.structuredResult().toCompletableFuture().join().value();
```

| `OutputStrategyMode` | Behavior |
| --- | --- |
| `AUTO` (default) | Uses native JSON Schema when supported; falls back to synthetic tool only on recognized format-unsupported errors |
| `NATIVE_JSON_SCHEMA` | Requires provider-native schema response format |
| `TOOL_FALLBACK` | Collects candidate JSON via a synthetic tool |

For idempotency, pass an `operationKey` to `promptStructured(message, contract, operationKey)`. After a restart, call `session.restoreStructured(runId, contract)` with the matching contract ID and schema fingerprint.

[Quickstart](/en/guide/quickstart) · [HITL approval](/en/core/hitl-approval)
