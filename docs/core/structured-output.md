<!-- @author kongweiguang -->

# 强类型结构化输出

`OutputContract<T>` 把稳定 id、Java 结果类型、Draft 2020-12 JSON Schema、策略和最大纠错次数绑定在一起。有效结果先完成 schema 校验，再解码到 `T`；非法候选不会作为有效值返回。

## 策略

| `OutputStrategyMode` | 行为 |
| --- | --- |
| `AUTO` | 根据模型能力与工具可用性选择原生 JSON Schema 或合成工具回退 |
| `NATIVE_JSON_SCHEMA` | 强制 provider 原生 JSON Schema response format |
| `TOOL_FALLBACK` | 通过合成工具收集结构化候选 |

`AUTO` 只在原生格式不受支持、且 provider 报告可识别的格式客户端错误时回退；鉴权、限流、传输错误不会被当成格式不支持而重试另一条路径。

## 定义和调用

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

`incidentSchema` 是应用构造的 Ja `JsonObject`。contract id 限制为 1–128 个 ASCII 字母、数字、点、下划线或连字符；纠错上限为 0–5。用版本化 id 表达持久化契约变化。

## 有界自纠错与恢复

候选按 schema 校验。拒绝的候选可在 contract 设定预算内反馈给模型修正；超出预算时运行以结构化输出错误结束。重启后恢复 structured run 时，调用方提供的 contract id 和 fingerprint 必须与持久化值匹配；Ja 不会从存储的字符串加载任意 Java 类。

```java
var run = session.promptStructured(
        UserMessage.text("Summarize the incident as JSON."), contract, "ticket-42-summary-v1");
```

operation key 可让相同请求幂等重试，但只能复用同一 contract 身份和 schema fingerprint。模型返回 null、无效 JSON 或不匹配类型时，不要绕过校验把原始文本强转成业务对象。

[模型能力路由](/core/models-and-streaming) · [会话幂等与恢复](/core/sessions-and-tree)
