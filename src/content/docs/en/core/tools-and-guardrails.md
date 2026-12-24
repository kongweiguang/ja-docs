---
title: Tools, Middleware & Guardrails
description: Master @JaTool (scalars, Records vs POJOs, -parameters, @JsonProperty, return types, auto-injection), Tools.define, ToolOrigin, ToolGuardrail, AgentMiddleware, ContextContributor, and large output protection.
---

<!-- @author kongweiguang -->

Tools give your agent hands to interact with business systems; guardrails (`ToolGuardrail`) decide whether a call is allowed, denied, transformed, or suspended for approval; and middleware (`AgentMiddleware`) hooks into 5 key points along the execution lifecycle.

This guide starts with the questions beginners hit most—**parameter naming, object parameters, return values, and auto-injection**—and progresses through guardrails, middleware, and concurrency rules.

---

## 1. Defining Tools (Beginner to Advanced)

### 1.1 Scalar Parameters, `@JaParam`, `-parameters` & `@JsonProperty`

Annotate a **`public`** method with `@JaTool` and describe its parameters with `@JaParam`:

```java
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import java.util.Optional;

public class WeatherTools {
    @JaTool(
            name = "get_weather",
            description = "Get real-time weather for a city",
            readOnly = true,
            concurrencySafe = true,
            replayPolicy = ReplayPolicy.SAFE)
    public String getWeather(
            @JaParam(description = "City name, e.g. Shanghai") String city,
            @JaParam(description = "Temperature unit: celsius or fahrenheit", required = false) String unit,
            Optional<String> language) {
        String effectiveUnit = unit == null || unit.isBlank() ? "celsius" : unit;
        String effectiveLang = language == null ? "en-US" : language.orElse("en-US");
        return city + ": sunny, 24 (unit=" + effectiveUnit + ", lang=" + effectiveLang + ")";
    }
}
```

Three parameter rules you must know:

1. **`@JaParam` has no `name` attribute**: it provides only `description()` (default `""`) and `required()` (default `true`). Parameter names are resolved in order:
   - If Jackson's `@JsonProperty("custom_name")` is present and non-blank, that alias wins;
   - Otherwise Ja reads `parameter.getName()` via reflection—which **requires compiling with `-parameters`** (see [Quickstart](/en/guide/quickstart#prerequisites)). Without either, Schema properties degrade to `arg0`, `arg1`!
2. **Declaring optional parameters**:
   - Use `@JaParam(required = false)`;
   - Or declare the type as `Optional<T>` (automatically treated as optional even without `@JaParam`).
3. **Watch out for primitive types (`int` / `boolean` / `double`)**: if the model omits a primitive parameter or passes `null`, binding throws `INVALID_ARGUMENT` (`Missing primitive parameter`). Use boxed types (`Integer` / `Boolean` / `Double`) or `Optional<T>` for optional numeric/boolean parameters.

### 1.2 Object Parameters (Java `Record` vs Regular POJO)

Tool parameters can be objects, including **nested objects, `List<T>`, `Map<String, T>`, `Enum`, `Optional<T>`, `BigDecimal`, `UUID`, `URI`, `URL`, and `java.time.*` (`Instant` / `LocalDate` / `LocalDateTime` / `Duration`, etc.)**.

**Strongly prefer Java `Record`**: component names are always retained in bytecode by the JVM spec, and Jackson 2 deserializes Records out of the box.

```java
import com.fasterxml.jackson.annotation.JsonProperty;
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import io.github.kongweiguang.ja.ai.stream.CancellationToken;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

public enum RefundReason {
    DAMAGED,
    WRONG_ITEM,
    NO_LONGER_NEEDED
}

public record RefundItem(
        @JaParam(description = "Product SKU code") String skuId,
        @JaParam(description = "Quantity to refund") int quantity) {}

public record RefundRequest(
        @JaParam(description = "Order ID, e.g. ORD-1024") String orderId,
        @JaParam(description = "Refund amount") BigDecimal amount,
        @JaParam(description = "Refund reason enum") RefundReason reason,
        @JaParam(description = "Additional note", required = false) String note,
        Optional<String> operatorRemark, // Optional<T> is automatically optional
        @JsonProperty("refund_items")
        @JaParam(description = "Line items to refund") List<RefundItem> items) {}

public class OrderTools {
    @JaTool(
            name = "refund_order",
            description = "Initiate a refund for a specified paid order",
            requiresApproval = true,
            replayPolicy = ReplayPolicy.NEVER)
    public String refundOrder(
            @JaParam(description = "Refund request payload") RefundRequest request,
            ToolCallContext context,           // Auto-injected; excluded from Schema
            CancellationToken cancellation) {  // Auto-injected; excluded from Schema
        cancellation.throwIfCancelled();
        return "tenant=" + context.sessionKey().tenantId()
                + ", accepted refund for " + request.orderId()
                + ", amount=" + request.amount()
                + ", items=" + request.items().size();
    }
}
```

#### Generated Draft 2020-12 JSON Schema (Very Important!)

Ja does **NOT** flatten a single object parameter to the root—it wraps it under the **method parameter name** (`request` here):

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "request": {
      "type": "object",
      "description": "Refund request payload",
      "properties": {
        "orderId": { "type": "string", "description": "Order ID, e.g. ORD-1024" },
        "amount": { "type": "number", "description": "Refund amount" },
        "reason": {
          "type": "string",
          "enum": ["DAMAGED", "WRONG_ITEM", "NO_LONGER_NEEDED"],
          "description": "Refund reason enum"
        },
        "note": { "type": "string", "description": "Additional note" },
        "operatorRemark": { "type": "string" },
        "refund_items": {
          "type": "array",
          "description": "Line items to refund",
          "items": {
            "type": "object",
            "properties": {
              "skuId": { "type": "string", "description": "Product SKU code" },
              "quantity": { "type": "integer", "description": "Quantity to refund" }
            },
            "required": ["skuId", "quantity"],
            "additionalProperties": false
          }
        }
      },
      "required": ["orderId", "amount", "reason", "refund_items"],
      "additionalProperties": false
    }
  },
  "required": ["request"],
  "additionalProperties": false
}
```

The LLM passes:

```json
{
  "request": {
    "orderId": "ORD-1024",
    "amount": 99.5,
    "reason": "DAMAGED",
    "refund_items": [{ "skuId": "SKU-001", "quantity": 1 }]
  }
}
```

#### 4 Essential Rules for Object Parameters

1. **The outer parameter name still relies on `-parameters`**: `RefundRequest`'s Record component names are always kept in bytecode, while the method parameter `request` still needs `-parameters` (or `@JsonProperty("request")`).
2. **Prefer `Record`; regular POJOs must be Jackson-deserializable**: `JavaTypeSchemaGenerator` scans `private` fields, while `ReflectiveToolRegistrar` deserializes using default Jackson 2 `ObjectMapper` visibility. Regular classes must provide a **no-arg constructor + getters/setters** (or `@JsonCreator`).
3. **Cyclic types are unsupported**: self-referencing types like `class Node { List<Node> children; }` fail fast with `Cyclic schema type is not supported`.
4. **Do not want the outer `"request": { ... }` wrapper?**
   - With 2–5 arguments, flat method parameters are cleanest and yield the highest LLM accuracy;
   - With many fields when you want a flat top-level JSON object, use programmatic **`Tools.define(...)`** (Section 1.5).

### 1.3 Auto-Injected Runtime Parameters (Excluded from JSON Schema)

These 3 parameter types are injected automatically anywhere in a `@JaTool` method signature and are **completely invisible to the model**:

| Type | Purpose & Key Methods |
| --- | --- |
| `ToolCallContext` | Current call context: `sessionKey()` (`tenantId` / `userId` / `sessionId`), `runKey()`, `toolCallId()`, `executionKey()` (idempotency key stable across safe replays), `attempt()`, `cancellation()`, `updateSink()` |
| `CancellationToken` | Cooperative cancellation token: `isCancelled()`, `throwIfCancelled()`, `onCancel(...)` |
| `ToolUpdateSink` | Progressive partial updates via **`updates.onUpdate(ToolResult.text("..."))`** (note: there is **no** `emitText` method) |

```java
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import io.github.kongweiguang.ja.agent.tool.ToolResult;
import io.github.kongweiguang.ja.agent.tool.ToolUpdateSink;
import io.github.kongweiguang.ja.ai.stream.CancellationToken;

public class OrderQueryTools {
    @JaTool(
            name = "query_order",
            description = "Look up order status by order ID",
            readOnly = true,
            concurrencySafe = true,
            replayPolicy = ReplayPolicy.SAFE)
    public String queryOrder(
            @JaParam(description = "Order ID, e.g. ORD-1024") String orderId,
            ToolCallContext ctx,
            CancellationToken cancellation,
            ToolUpdateSink updates) {
        updates.onUpdate(ToolResult.text("Querying order " + orderId + " ..."));
        cancellation.throwIfCancelled();
        return "tenant=" + ctx.sessionKey().tenantId()
                + ", execKey=" + ctx.executionKey()
                + ", order=" + orderId
                + ", status=PAID";
    }
}
```

### 1.4 Supported `@JaTool` Return Types

`ReflectiveToolRegistrar` converts all of the following into `ToolResult` automatically:

| Return Type | Conversion Behavior |
| --- | --- |
| `String` | Wrapped as `ToolResult.text(str)` |
| `ToolResult` | Passed through verbatim (control `isError`, `details`, `terminate`, multimodal `ContentBlock`) |
| `JsonValue` (`JsonObject` / `JsonArray`) | Serialized to JSON text and preserved as `details` audit payload |
| `ContentBlock` / `List<ContentBlock>` | Sent directly as model-visible content blocks (e.g. images) |
| Any POJO / `Record` / collection / number / boolean | Serialized with Jackson 2 to JSON text and parsed into `details` |
| `void` / `null` | Wrapped as `ToolResult.text("")` |
| `CompletionStage<T>` / `CompletableFuture<T>` | Awaited asynchronously, then converted using the rules above |

### 1.5 Three Registration Modes & `ToolOrigin`

Ja supports **annotation-reflective (`@JaTool`)**, **programmatic zero-reflection (`Tools.define`)**, and **full SPI (`AgentTool`)**:

1. **`@JaTool` + `toolsFromObject(bean)`**: call `Ja.agent().toolsFromObject(new OrderTools())` in pure Java, or annotate `@Component` in Spring Boot / Solon for automatic scanning.
2. **Programmatic zero-reflection `Tools.define(...)`** (ideal for dynamic schemas, flat top-level JSON arguments, or reflection-free startup):

```java
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import io.github.kongweiguang.ja.agent.tool.ToolFlags;
import io.github.kongweiguang.ja.agent.tool.ToolResult;
import io.github.kongweiguang.ja.agent.tool.Tools;
import io.github.kongweiguang.ja.ai.json.JacksonJsonCodec;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import java.util.concurrent.CompletableFuture;

record FlatOrderFilter(String orderId, String status) {}

var jsonCodec = new JacksonJsonCodec();
var flatSearchTool = Tools.define(
        "search_orders",
        "Search orders using flat top-level criteria (no request wrapper)",
        JsonObject.builder()
                .put("type", "object")
                .put("properties", JsonObject.builder()
                        .put("orderId", JsonObject.builder().put("type", "string").build())
                        .put("status", JsonObject.builder().put("type", "string").build())
                        .build())
                .put("additionalProperties", false)
                .build(),
        ToolFlags.builder()
                .readOnly(true)
                .concurrencySafe(true)
                .replayPolicy(ReplayPolicy.SAFE)
                .build(),
        (ctx, args, cancel, updates) -> {
            FlatOrderFilter filter = jsonCodec.deserialize(jsonCodec.toJson(args), FlatOrderFilter.class);
            return CompletableFuture.completedFuture(
                    ToolResult.text("matched tenant=" + ctx.sessionKey().tenantId() + " filter=" + filter));
        });
```

3. **Custom `AgentTool` SPI**: implement `AgentTool` directly to customize `origin()` or include external environment/policy digests in `environmentFingerprint()` (prevents approval drift across policy changes).

:::tip[Never guess tool source from name prefixes: use sealed `ToolOrigin`]
Every Ja 0.3.3 tool exposes a strongly typed sealed **`ToolOrigin`** via `AgentTool.origin()`:
- `ToolOrigin.Local`: host JVM `@JaTool` or `Tools.define` tool;
- `ToolOrigin.Extension`: tool registered by an `AgentExtension` (e.g. Skills, Workspace);
- `ToolOrigin.Mcp`: remote MCP tool bridged by `McpExtension`.
:::

### 1.6 `@JaTool` / `ToolFlags` Attributes & Batch Concurrency Rules

| Attribute | Default | Runtime Effect |
| --- | --- | --- |
| `name` / `description` | method name / `""` | Model-facing name and description |
| `readOnly` | `false` | Declares no observable side effects |
| `concurrencySafe` | `true` | Whether independent calls may run concurrently on virtual threads |
| `evictable` / `prunable` | `true` / `true` | Set `prunable = false` to exempt critical output from Tier-1 pruning |
| `requiresApproval` | `false` | Mandatory human approval (cannot be bypassed by `AskInput` or `ask_user`) |
| `returnDirect` | `false` | Returns directly as the final answer when every call in the batch succeeds with `returnDirect = true` |
| `replayPolicy` | `NEVER` | `SAFE` (replayable on crash) or `NEVER` (transitions to `OUTCOME_UNKNOWN` when ambiguous) |

**Batch concurrency rule**: `ToolBatchExecutor` runs on virtual threads in parallel **only** when `ToolExecutionPolicy.mode() == PARALLEL` and **every executable tool in the batch has `concurrencySafe = true`** (bounded by `maxConcurrent`). If any executable tool sets `concurrencySafe = false`, the entire batch runs sequentially. In both modes, **results always commit in original assistant order**.

---

## 2. Guardrails (`ToolGuardrail`)

`ToolGuardrail` runs during `PREPARE_TOOLS` and returns one of 5 sealed **`GuardrailDecision`** variants:

| Variant | Constructor | Effect |
| --- | --- | --- |
| `Allow` | `new GuardrailDecision.Allow()` | Proceed |
| `Deny` | `new GuardrailDecision.Deny(String reason)` | Reject and return the reason to the model |
| `Transform` | `new GuardrailDecision.Transform(JsonObject arguments)` | Rewrite arguments and **re-validate against Schema** |
| `AskApproval` | `new GuardrailDecision.AskApproval(String reason, JsonObject argumentSummary)` | Suspend for human approval |
| `AskInput` | `new GuardrailDecision.AskInput(String title, String description, JsonObject schema)` | Suspend with a form (cannot bypass mandatory approval) |

**Evaluation invariants (critical)**:
- **Single-pass non-short-circuiting**: preflight runs every guardrail and `beforeToolCall` across every call without stopping at the first `AskApproval`—so a **later `Deny` always overrides an earlier `AskApproval`**.
- **Mandatory re-validation**: arguments rewritten by `Transform` are immediately re-validated against the tool's JSON Schema.
- **No bypassing mandatory approval**: if a tool has `requiresApproval = true` (or appears in `ApprovalPolicy.requiredTools`), returning `AskInput` is rejected.

```java
import io.github.kongweiguang.ja.agent.middleware.GuardrailDecision;
import io.github.kongweiguang.ja.agent.middleware.ToolGuardrail;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import java.math.BigDecimal;

ToolGuardrail refundGuardrail = (ctx, tool, args) -> {
    if (!"refund_order".equals(tool.definition().name())) {
        return new GuardrailDecision.Allow();
    }
    // If refund_order wraps a RefundRequest object parameter, read from args.getObject("request")
    JsonObject payload = args.getObject("request").orElse(args);
    BigDecimal amount = payload.getNumber("amount")
            .map(n -> new BigDecimal(n.toString()))
            .orElse(BigDecimal.ZERO);
    if (amount.compareTo(new BigDecimal("10000")) > 0) {
        return new GuardrailDecision.Deny("Single automatic refund cannot exceed 10,000");
    }
    if (amount.compareTo(new BigDecimal("500")) > 0) {
        return new GuardrailDecision.AskApproval("Refunds above 500 require human review", payload);
    }
    return new GuardrailDecision.Allow();
};
```

---

## 3. Middleware (`AgentMiddleware`) & `ContextContributor`

| Hook Method | Phase | Typical Use |
| --- | --- | --- |
| `observeRun(RunKey)` | Before `RunStarted` | Metrics, tracing, audit |
| `transformContext(TurnContext, List<Message>)` | `PREPARE_TURN` | Request-level redaction/filtering (non-persistent) |
| `beforeToolCall(ToolCallContext, AgentTool, JsonObject)` | `PREPARE_TOOLS` (after guardrails) | Interception, argument normalization |
| `afterToolCall(ToolCallContext, AgentTool, JsonObject, ToolResult)` | `EXECUTE_TOOLS` (before pruning) | Result sanitization, audit metadata |
| `afterTurn(TurnContext)` | `FINALIZE_TURN` | Return `Optional<TurnDecision>` to continue or stop |

- `ContextContributor` lives in **`io.github.kongweiguang.ja.agent.middleware`**, suited for dynamic per-turn prompt fragments (e.g. tenant-scoped Skills directories).
- Use `TurnPlanner` to switch models, tool allowlists, or cache policies per turn.

```java
import io.github.kongweiguang.ja.agent.middleware.AgentMiddleware;
import io.github.kongweiguang.ja.agent.middleware.ContextContribution;
import io.github.kongweiguang.ja.agent.middleware.ContextContributor;
import io.github.kongweiguang.ja.agent.tool.AgentTool;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import io.github.kongweiguang.ja.agent.tool.ToolResult;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

Logger log = LoggerFactory.getLogger("ja.audit");

AgentMiddleware auditMiddleware = new AgentMiddleware() {
    @Override
    public int order() {
        return 10; // Ascending; ties keep registration order
    }

    @Override
    public ToolResult afterToolCall(
            ToolCallContext context, AgentTool tool, JsonObject arguments, ToolResult result) {
        log.info("tool={} tenant={} error={} duration={}",
                tool.definition().name(),
                context.sessionKey().tenantId(),
                result.isError(),
                result.duration());
        return result;
    }
};

ContextContributor tenantFacts = (turnContext, cancellation) -> {
    String note = "Current tenant: " + turnContext.sessionKey().tenantId();
    return CompletableFuture.completedFuture(List.of(
            new ContextContribution("tenant-facts", note, 50, 256, turnContext.sessionKey().tenantId())));
};
```

---

## 4. Large Output Head+Tail Protection

`DefaultToolOutputProjector` caps individual tool outputs at **64 KiB / 2,000 lines**, applying UTF-8-safe `head + tail` truncation so huge query results cannot blow out the context window. Mark full-document tools (like `read_skill` or `read_file`) with **`prunable = false`** to opt out of Tier-1 pruning.
