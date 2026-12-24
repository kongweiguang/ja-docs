---
title: Structured Output
description: Decode agent output into nested Java Records via OutputContracts.forRecord with Draft 2020-12 JSON Schema validation, supported types, two entry points, strategies, and recovery registration.
---

<!-- @author kongweiguang -->

Ja 0.3.4 delivers end-to-end typed structured output via **`OutputContract<T>`**: it generates a strict Draft 2020-12 JSON Schema from Java types, picks native structured output or tool fallback from model capabilities, enforces strict JSON parsing and Schema validation, and triggers bounded self-correction on violations.

## 1. Quickstart: Nested `Record` + `Enum` + `Optional` + `@JsonProperty`

Just like `@JaTool`, annotate `Record` components with `@JaParam` (description / requiredness) and `@JsonProperty` (custom JSON field names). **`Record` component names are always preserved in bytecode without `-parameters`**.

```java
import com.fasterxml.jackson.annotation.JsonProperty;
import io.github.kongweiguang.ja.agent.output.OutputContract;
import io.github.kongweiguang.ja.agent.output.OutputContracts;
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.ai.model.UserMessage;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

public enum Severity { P0, P1, P2 }

public record ActionItem(
        @JaParam(description = "Owning team") String owner,
        @JaParam(description = "Concrete remediation task") String task) {}

public record IncidentReport(
        @JaParam(description = "Incident severity") Severity severity,
        @JaParam(description = "One-line root cause summary") String summary,
        @JaParam(description = "Estimated impacted amount", required = false) BigDecimal impactedAmount,
        Optional<String> rootCauseComponent, // Optional<T> is automatically optional
        @JsonProperty("action_items")
        @JaParam(description = "Recommended remediation action list") List<ActionItem> actionItems) {}

OutputContract<IncidentReport> contract =
        OutputContracts.forRecord("incident_report_v1", IncidentReport.class);

AgentRun<IncidentReport> run = session.promptStructured(
        UserMessage.text("Analyze payment timeout logs from the last 10 minutes and return a structured incident report."),
        contract);

AgentResult<IncidentReport> result = run.result().toCompletableFuture().join();
if (result.isSuccess()) {
    IncidentReport report = result.value();
    System.out.println(report.severity() + ": " + report.summary());
}
```

## 2. Which Entry Point Should I Use?

| Call | When to Use |
| --- | --- |
| `session.promptStructured(msg, contract)` | Quick demos or in-process calls needing no extra `operationKey` / `profileId` |
| `session.start(RunRequest.<T>builder().text(...).operationKey(...).output(contract).build())` | **Recommended in production**: binds `operationKey`, Profile, budget, or runtime overrides |

:::caution[Pre-register contracts for cross-process / post-restart recovery]
`session.promptStructured(msg, contract)` supports execution and approval suspend/resume while the **same `AgentRuntime` stays live**. If a run may undergo **cross-process takeover or recovery after a restart**, register the contract via **`AgentRuntime.Builder.outputContract(contract)`** when constructing the runtime!
:::

## 3. Supported & Unsupported Java Types

Structured output reuses `JavaTypeSchemaGenerator` and enforces a closed root object (`additionalProperties: false`):

| Java Type | Generated JSON Schema | Notes |
| --- | --- | --- |
| `String` / `char` / `Character` / `UUID` / `URI` / `URL` | `"type": "string"` | Standard scalar strings |
| `Instant` / `Duration` / `LocalDate` / `LocalDateTime` / `LocalTime` / `OffsetDateTime` / `OffsetTime` / `ZonedDateTime` / `ZoneId` / `Year` / `YearMonth` / `MonthDay` / `Period` | `"type": "string"` | ISO-8601 strings via Jackson `JavaTimeModule` |
| `byte` / `short` / `int` / `long` (and boxed) / `BigInteger` | `"type": "integer"` | Integer types |
| `float` / `double` (and boxed) / `BigDecimal` | `"type": "number"` | Exact `BigDecimal` validation avoids floating-point drift |
| `boolean` / `Boolean` | `"type": "boolean"` | Boolean |
| `Enum` | `"type": "string", "enum": [...]` | Emits enum constant `name()` |
| `T[]` / `Collection<T>` / `List<T>` / `Set<T>` | `"type": "array", "items": ...` | Supports nested generics |
| `Map<String, V>` | `"type": "object", "additionalProperties": ...` | Dynamic key-value map |
| `Optional<T>` | Unwrapped `T`, **optional** by default | Override with `@JaParam(required = true)` |
| Nested `Record` / POJO | Closed `"type": "object"` (`additionalProperties: false`) | Strongly prefer `Record`; POJOs need no-arg ctor + getters/setters |
| **Cyclic types** (e.g. `Node -> List<Node>`) | **Unsupported** | Fails fast with `INVALID_ARGUMENT` |
| **Non-object root types** (e.g. root `List` or scalar) | **Unsupported** | Root schema must be `"object"` |

## 4. Factories & Three Strategy Modes (`OutputStrategyMode`)

| Factory Method | Description |
| --- | --- |
| `OutputContracts.forRecord(id, MyRecord.class)` | **Recommended**: generates strict Draft 2020-12 Schema from a Java Record |
| `OutputContracts.of(id, MyType.class, customSchema)` | Supports custom `enum` / `minimum` / `pattern` constraints |
| `OutputContracts.json(id, customSchema)` | Dynamic Schema returning a validated `JsonObject` |
| `OutputContracts.text()` | Default plain-text sentinel contract (`id = "text"`) |

| Strategy Mode | Behavior |
| --- | --- |
| `AUTO` (default) | Checks model capabilities and Schema subset; uses native JSON Schema when supported, otherwise falls back to `TOOL_FALLBACK` |
| `NATIVE_JSON_SCHEMA` | Forces native JSON Schema (note: **not** `NATIVE_SCHEMA`) |
| `TOOL_FALLBACK` | Injects synthetic tool `ja_submit_output`; works on any tool-calling gateway |

:::tip[Why do custom origins default to `TOOL_FALLBACK` under `AUTO`?]
Third-party compatible gateways vary widely in `response_format: json_schema` support. Custom origins default to conservative capabilities so `AUTO` safely falls back to `TOOL_FALLBACK`.

Once you verify native support, declare only the capabilities you actually validated instead of applying `ModelCapabilities.openAiOfficialDefaults()` (which also claims image/PDF, schema-with-tools, and named tool choice support):

```java
import io.github.kongweiguang.ja.ai.model.AttachmentLimits;
import io.github.kongweiguang.ja.ai.model.MediaModality;
import io.github.kongweiguang.ja.ai.model.ModelCapabilities;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import java.util.Set;

ModelCapabilities verifiedGateway = new ModelCapabilities(true, true, false, true, Set.of(MediaModality.TEXT), Set.of(), AttachmentLimits.defaults());
ModelRef gatewayModel = ModelRef.openAi("deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY")
        .withProvider("deepseek")
        .withCapabilities(verifiedGateway);
```
:::

## 5. Self-Correction & Failure Handling

```java
import io.github.kongweiguang.ja.agent.output.OutputStrategyMode;

OutputContract<IncidentReport> strictContract = OutputContracts
        .forRecord("incident_report_v1", IncidentReport.class)
        .withStrategy(OutputStrategyMode.AUTO)
        .withMaxCorrectionAttempts(3); // allowed range 0..5, default 2
```

When model output is malformed JSON (including duplicate keys or trailing tokens caught by `parseStrictObject`) or fails Draft 2020-12 validation:
1. The engine emits `AgentEvent.OutputCorrectionRequested`;
2. It runs a `finalOnly = true` self-correction turn passing exact validation errors back to the model;
3. Exhausting `maxCorrectionAttempts` fails with **`OUTPUT_VALIDATION_FAILED` (`C0210`)**.
