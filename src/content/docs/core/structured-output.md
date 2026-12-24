---
title: 强类型结构化输出
description: 使用 OutputContracts.forRecord 将推理输出校验并解码为嵌套 Java Record，掌握支持的 Java 类型、两种调用入口、三种策略与跨进程恢复契约注册。
---

<!-- @author kongweiguang -->

Ja 0.3.4 通过 **`OutputContract<T>`** 提供端到端的结构化输出能力：从 Java 类型自动生成严格的 Draft 2020-12 JSON Schema、按模型能力选择原生结构化或工具回退策略、执行严格 JSON 解析与 Schema 校验，并在格式违规时触发有界自纠错。

## 1. 快速上手：嵌套 `Record` + `Enum` + `Optional` + `@JsonProperty`

与 `@JaTool` 一样，你可以在 `Record` 组件上直接标注 `@JaParam`（描述/是否必填）和 `@JsonProperty`（自定义 JSON 字段名）。**`Record` 组件名天生保留在字节码中，不依赖 `-parameters`**。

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
        @JaParam(description = "负责团队") String owner,
        @JaParam(description = "具体修复动作") String task) {}

public record IncidentReport(
        @JaParam(description = "严重级别") Severity severity,
        @JaParam(description = "一句话根因总结") String summary,
        @JaParam(description = "预估影响订单金额（元）", required = false) BigDecimal impactedAmount,
        Optional<String> rootCauseComponent, // Optional<T> 自动视为非必填
        @JsonProperty("action_items")
        @JaParam(description = "建议执行的修复动作列表") List<ActionItem> actionItems) {}

OutputContract<IncidentReport> contract =
        OutputContracts.forRecord("incident_report_v1", IncidentReport.class);

AgentRun<IncidentReport> run = session.promptStructured(
        UserMessage.text("查询近 10 分钟支付超时日志，并输出结构化故障报告。"),
        contract);

AgentResult<IncidentReport> result = run.result().toCompletableFuture().join();
if (result.isSuccess()) {
    IncidentReport report = result.value();
    System.out.println(report.severity() + ": " + report.summary());
}
```

## 2. 两种调用入口怎么选？

| 调用方式 | 适用场景 |
| --- | --- |
| `session.promptStructured(msg, contract)` | 快速演示或不需要额外 `operationKey` / `profileId` 的进程内调用 |
| `session.start(RunRequest.<T>builder().text(...).operationKey(...).output(contract).build())` | **生产推荐**：同时绑定幂等键 `operationKey`、Profile、预算或运行时覆盖项 |

:::caution[跨进程 / 重启后恢复必须预注册契约]
`session.promptStructured(msg, contract)` 适合**同一存活 `AgentRuntime` 进程内**的执行与审批挂起/恢复。如果运行可能遭遇**跨进程接管或服务重启后崩溃恢复**，请务必在构建运行时时通过 **`AgentRuntime.Builder.outputContract(contract)`** 预注册该契约！
:::

## 3. 支持与不支持的 Java 类型速查

结构化输出底层复用 `JavaTypeSchemaGenerator`，并强制根类型为封闭对象（`additionalProperties: false`）：

| Java 类型 | 生成的 JSON Schema | 说明 |
| --- | --- | --- |
| `String` / `char` / `Character` / `UUID` / `URI` / `URL` | `"type": "string"` | 常见标量文本 |
| `Instant` / `Duration` / `LocalDate` / `LocalDateTime` / `LocalTime` / `OffsetDateTime` / `OffsetTime` / `ZonedDateTime` / `ZoneId` / `Year` / `YearMonth` / `MonthDay` / `Period` | `"type": "string"` | ISO-8601 字符串，由 Jackson `JavaTimeModule` 反序列化 |
| `byte` / `short` / `int` / `long`（及包装类）/ `BigInteger` | `"type": "integer"` | 整数类型 |
| `float` / `double`（及包装类）/ `BigDecimal` | `"type": "number"` | 使用精确 `BigDecimal` 校验，避免浮点误差 |
| `boolean` / `Boolean` | `"type": "boolean"` | 布尔值 |
| `Enum` | `"type": "string", "enum": [...]` | 按枚举常量 `name()` 输出 |
| `T[]` / `Collection<T>` / `List<T>` / `Set<T>` | `"type": "array", "items": ...` | 支持嵌套泛型 |
| `Map<String, V>` | `"type": "object", "additionalProperties": ...` | 动态键值对象 |
| `Optional<T>` | 解包为 `T` 并默认**非必填** | 除非显式标 `@JaParam(required = true)` |
| 嵌套 `Record` / POJO | 封闭 `"type": "object"`（`additionalProperties: false`） | 强烈推荐 `Record`；POJO 需提供无参构造 + getter/setter |
| **循环引用类型**（如 `Node -> List<Node>`） | **不支持** | 快速失败抛 `INVALID_ARGUMENT` |
| **非对象根类型**（如直接 `OutputContracts.of("x", List.class, ...)` 或标量） | **不支持** | 根节点必须为 `object` |

## 4. 工厂方法与三种执行策略（`OutputStrategyMode`）

| 工厂方法 | 说明 |
| --- | --- |
| `OutputContracts.forRecord(id, MyRecord.class)` | **推荐**：从 Java Record 自动生成严格 Draft 2020-12 Schema |
| `OutputContracts.of(id, MyType.class, customSchema)` | 支持精细化 `enum` / `minimum` / `pattern` 约束 |
| `OutputContracts.json(id, customSchema)` | 动态 Schema，校验后直接得到 `JsonObject` |
| `OutputContracts.text()` | 默认纯文本契约（`id = "text"`） |

| 策略模式 | 行为说明 |
| --- | --- |
| `AUTO`（默认） | 校验模型能力与 Schema 子集兼容性，支持走原生，否则自动降级 `TOOL_FALLBACK` |
| `NATIVE_JSON_SCHEMA` | 强制原生 JSON Schema（注意**不是** `NATIVE_SCHEMA`） |
| `TOOL_FALLBACK` | 注入合成工具 `ja_submit_output`，兼容所有支持工具调用的网关 |

:::tip[为什么自定义 Origin 默认会走 `TOOL_FALLBACK`？]
第三方厂商与网关（自定义 Origin）对 `response_format: json_schema` 的支持差异很大，因此 `ModelRef` 在自定义 Origin 上默认使用 `CompatibilityProfile.conservative()` 与 `ModelCapabilities.conservative()`，`AUTO` 策略会自动回退到更稳妥的 `TOOL_FALLBACK`。

确认网关原生支持后，应按实际已验证能力精确声明，不要为了开启原生 Schema 就直接套用 `ModelCapabilities.openAiOfficialDefaults()`（它会顺带声称支持图片、PDF、带工具原生 Schema 与命名工具选择）：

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

## 5. 自纠错与校验失败处理

```java
import io.github.kongweiguang.ja.agent.output.OutputStrategyMode;

OutputContract<IncidentReport> strictContract = OutputContracts
        .forRecord("incident_report_v1", IncidentReport.class)
        .withStrategy(OutputStrategyMode.AUTO)
        .withMaxCorrectionAttempts(3); // 允许范围 0..5，默认 2 次
```

当模型输出不合法 JSON（包括重复 key 或尾随 token，由 `parseStrictObject` 拦截）或未通过 Draft 2020-12 Schema 校验时：
1. 框架发出 `AgentEvent.OutputCorrectionRequested` 事件；
2. 发起 `finalOnly = true` 的自纠错轮次，将具体校验错误交回模型修正；
3. 超过 `maxCorrectionAttempts` 仍失败时，终止并抛出 **`OUTPUT_VALIDATION_FAILED`（`C0210`）**。
