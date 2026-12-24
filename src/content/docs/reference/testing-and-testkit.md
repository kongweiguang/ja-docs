---
title: 确定性测试与 Testkit（ja-agent-testkit）
description: 使用 ScriptedModelScenario、RecordingTool、ApprovalScenario、ManualClock、FaultInjectingStore 与 StoreContract 编写零凭据确定性测试。
---

<!-- @author kongweiguang -->

`ja-agent-testkit` 让你在 **零凭据、零网络、毫秒级耗时** 下确定性验证工具编排、审批恢复、死循环保护、上下文压缩、崩溃故障注入与自定义 `AgentStore` 契约。

## 1. 引入依赖

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-testkit</artifactId>
  <version>0.3.4</version>
  <scope>test</scope>
</dependency>
```

## 2. 7 大核心组件

| 组件 | 作用 |
| --- | --- |
| `ScriptedModelScenario` | 实现 `ModelProvider`，按剧本编排多轮文本分片、工具调用、`LENGTH` 截断与错误响应 |
| `RecordingTool` | 记录调用参数/上下文/取消状态，支持定制返回与故障 |
| `ApprovalScenario` | 封装 `awaitSuspended`、`approveAll` / `denyAll` 与 `submitInput` |
| `ManualClock` | 可控 `Clock`，通过 `advance(Duration)` 瞬间推进租约与审批超时 |
| `FaultInjectingStore` | 在指定 `RunCommit` 前后注入一次性或持续性故障 |
| `AgentEventAssertions` | 事件序列断言（`assertCompleted`、`assertNoDanglingToolCalls`、`assertOrder`） |
| `StoreContract` | JUnit 5 抽象契约基类，验证 5 端口全部不变量（含 `RenewResult`、`CancelResult`、`RecoveryCursor`、`DueSuspensionCursor`、`RetentionBatchResult`） |

## 3. 快速示例：审批流确定性单测

```java
ScriptedModelScenario scenario = new ScriptedModelScenario()
        .respondToolCall("call-1", "refund_order",
                JsonObject.builder().put("orderId", "ORD-1024").put("amount", 128).build())
        .respondText("订单 ORD-1024 ", "已完成 128 元退款。");

RecordingTool refundTool = RecordingTool.builder("refund_order")
        .description("执行订单退款")
        .requiresApproval(true)
        .returnsText("refunded ORD-1024")
        .build();

ManualClock clock = ManualClock.atDefaultEpoch();
try (AgentRuntime runtime = Ja.agent()
        .model(ModelRef.mock("scripted"))
        .providerRegistry(new ProviderRegistry().register(scenario))
        .tool(refundTool)
        .clock(clock)
        .build()) {
    AgentSession session = runtime.openSession();
    AgentRun<String> run = session.prompt("给订单 ORD-1024 退款 128 元");

    ApprovalScenario approval = ApprovalScenario.of(session);
    approval.awaitSuspended(run.runId(), Duration.ofSeconds(5));
    approval.approveAll(run.runId(), "finance-alice", "核验通过");

    assertThat(run.result().toCompletableFuture().join().state()).isEqualTo(RunState.COMPLETED);
    assertThat(refundTool.invocationCount()).isEqualTo(1);
}
```
