---
title: 强类型结构化输出
description: 使用 OutputContracts.forRecord 将推理输出校验并解码为 Java Record，掌握三种策略与跨进程恢复契约注册。
---

<!-- @author kongweiguang -->

Ja 1.0 通过 **`OutputContract<T>`** 提供端到端的结构化输出能力：自动生成 Draft 2020-12 JSON Schema、自动选择原生结构化或工具回退策略、执行 5 步严格校验并在违规时触发有界自纠错。

## 1. 快速上手：`OutputContracts.forRecord`

```java
import io.github.kongweiguang.ja.agent.output.OutputContract;
import io.github.kongweiguang.ja.agent.output.OutputContracts;
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.ai.model.UserMessage;
import java.util.List;

public record IncidentReport(
        @JaParam(description = "严重级别：P0 / P1 / P2") String severity,
        @JaParam(description = "一句话根因总结") String summary,
        @JaParam(description = "建议执行的修复动作") List<String> actionItems
) {}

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

:::caution[跨进程 / 重启后恢复契约注册]
`session.promptStructured(msg, contract)` 适合**同一存活 `AgentRuntime` 进程内**的执行与审批挂起/恢复。如果运行需要在**跨进程接管或服务重启后崩溃恢复**，请务必在构建运行时通过 **`AgentRuntime.Builder.outputContract(contract)`** 预注册该契约！
:::

## 2. 工厂方法与三种执行策略（`OutputStrategyMode`）

| 工厂方法 | 说明 |
| --- | --- |
| `OutputContracts.forRecord(id, MyRecord.class)` | 推荐：从 Java Record 自动生成严格 Draft 2020-12 Schema |
| `OutputContracts.of(id, MyType.class, customSchema)` | 支持精细化 `enum` / `minimum` / `pattern` 约束 |
| `OutputContracts.json(id, customSchema)` | 动态 Schema，校验后直接得到 `JsonObject` |
| `OutputContracts.text()` | 默认纯文本契约（`id = "text"`） |

| 策略模式 | 行为说明 |
| --- | --- |
| `AUTO`（默认） | 校验模型能力与 Schema 子集兼容性，支持走原生否则自动降级 `TOOL_FALLBACK` |
| `NATIVE_JSON_SCHEMA` | 强制原生 JSON Schema（注意不是 `NATIVE_SCHEMA`） |
| `TOOL_FALLBACK` | 注入合成工具 `ja_submit_output`，兼容所有支持工具调用的网关 |

所有契约支持 `.withStrategy(...)` 与 `.withMaxCorrectionAttempts(0..5)`（默认 `2` 次），校验失败后触发 `OutputCorrectionRequested` 事件与 `finalOnly=true` 自纠错轮次；耗尽后抛出 `OUTPUT_VALIDATION_FAILED`（`C0210`）。
