<!-- @author kongweiguang -->

# Typed structured output

`OutputContract<T>` binds a stable id, Java result type, Draft 2020-12 JSON Schema, strategy, and bounded correction budget. Candidates are schema-validated before decoding to `T`.

## Strategy modes

| Mode | Behavior |
| --- | --- |
| `AUTO` | Choose provider-native JSON Schema or synthetic-tool fallback from capabilities and tool availability |
| `NATIVE_JSON_SCHEMA` | Require the provider-native response format |
| `TOOL_FALLBACK` | Collect the candidate through a synthetic tool call |

`AUTO` falls back only when a recognizable format-related client error indicates that native schema mode is unsupported. Authentication, rate-limit, and transport failures are not treated as format incompatibility.

## Define and run a contract

```java
record IncidentReport(String severity, String summary) {}

OutputContract<IncidentReport> contract = new OutputContract<>(
        "incident_report_v1",
        IncidentReport.class,
        incidentSchema,
        OutputStrategyMode.AUTO,
        2);

StructuredAgentRun<IncidentReport> run = session.promptStructured(
        UserMessage.text("Analyze the timeout incident."), contract);
IncidentReport report = run.structuredResult()
        .toCompletableFuture().join().value();
```

`incidentSchema` is a Ja `JsonObject` created by the application. Contract ids are 1–128 ASCII letters, digits, dots, underscores, or hyphens. The correction budget is from 0 through 5.

## Correction and restore

Invalid candidates can be returned to the model within the configured correction budget. Exhaustion ends the structured run with an output error. On restore, the supplied contract id and fingerprint must match the persisted values; Ja does not load Java classes from persisted strings.

[Runtime model routing](/en/core/runtime-and-loop) · [Session idempotency](/en/guide/quickstart)
