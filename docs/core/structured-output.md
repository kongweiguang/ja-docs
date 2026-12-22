<!-- @author kongweiguang -->

# 强类型结构化输出

做工单分类、信息抽取、故障归因时，我们通常不想要一段自由发挥的文本，而是想直接拿到一个合法的 Java Record。Ja 的 `OutputContract<T>` 会自动生成 JSON Schema、校验模型输出，并在出错时做有限次数的自纠错。

## 最简示例：直接输出 Java Record

用 `OutputContracts.forRecord(...)` 不需要手写 JSON Schema：

```java
import io.github.kongweiguang.ja.agent.application.OutputContracts;
import io.github.kongweiguang.ja.agent.domain.output.OutputContract;
import io.github.kongweiguang.ja.agent.domain.output.StructuredAgentRun;
import io.github.kongweiguang.ja.ai.domain.model.UserMessage;

public record IncidentReport(String severity, String summary) {}

OutputContract<IncidentReport> contract =
        OutputContracts.forRecord("incident_report_v1", IncidentReport.class);

StructuredAgentRun<IncidentReport> run = session.promptStructured(
        UserMessage.text("分析这段报错：数据库连接池耗尽导致下单超时 5 秒。"),
        contract);

IncidentReport report = run.structuredResult()
        .toCompletableFuture().join()
        .value();

System.out.println(report.severity()); // 例如 HIGH
System.out.println(report.summary());  // 结构化摘要
```

结构化输出和工具可以同时用：Agent 会先调用工具查完数据，最后按契约返回合法的 `IncidentReport`。

## 三种策略怎么选？

```text
session.promptStructured(msg, contract)
   │
   ├─ NATIVE_JSON_SCHEMA ──► 直接通过协议原生 response_format 下发 schema
   ├─ TOOL_FALLBACK      ──► 注入合成工具收集候选 JSON
   └─ AUTO（默认）        ──► 先按模型能力走原生；仅在协议报「不支持格式」时回退到工具模式
```

| `OutputStrategyMode` | 适用场景 |
| --- | --- |
| `AUTO`（默认） | 绝大多数业务场景；鉴权、限流、网络错误不会误触发回退 |
| `NATIVE_JSON_SCHEMA` | 明确知道目标模型支持原生 JSON Schema |
| `TOOL_FALLBACK` | 模型端点不支持原生 schema，或者和工具并发使用时更稳定 |

## 自定义 Schema 与自纠错

如果不想绑死 Java Record，或者要自己控制 schema 细节和重试次数，可以用 `OutputContracts.json(...)` 或 `OutputContracts.of(...)`：

```java
JsonObject schema = JsonObject.builder()
        .put("type", "object")
        .put("properties", JsonObject.builder()
                .put("sentiment", JsonObject.builder()
                        .put("type", "string")
                        .put("enum", List.of("positive", "neutral", "negative"))
                        .build())
                .build())
        .put("required", List.of("sentiment"))
        .build();

OutputContract<JsonObject> contract = OutputContracts.json(
        "sentiment_v1", schema, OutputStrategyMode.AUTO, 2); // 最多自纠错 2 次（允许 0–5）
```

模型输出的 JSON 不符合 Draft 2020-12 Schema 时，Ja 会把具体校验错误喂回模型修正；超出纠错预算则以结构化输出错误结束，绝不把非法文本强转成业务对象。

## 幂等与重启恢复

```java
// 传入 operationKey，相同请求重试会复用同一运行
var run = session.promptStructured(
        UserMessage.text("汇总工单 42"), contract, "ticket-42-summary-v1");

// 服务重启后按 runId 恢复（contract id 和 schema fingerprint 必须与落盘一致）
var restored = session.restoreStructured(run.runId(), contract);
```

契约字段变化时请升级 id（如 `incident_report_v2`），Ja 不会从数据库字符串动态加载任意 Java 类。

[模型与流式协议](/core/models-and-streaming) · [会话幂等与恢复](/core/sessions-and-tree)
