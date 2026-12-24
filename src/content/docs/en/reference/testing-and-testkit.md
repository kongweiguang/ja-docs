---
title: Testkit & StoreContract (ja-agent-testkit)
description: Write zero-credential deterministic tests using ScriptedModelScenario, RecordingTool, ApprovalScenario, ManualClock, FaultInjectingStore, and StoreContract.
---

<!-- @author kongweiguang -->

`ja-agent-testkit` lets you verify tool orchestration, approval resume flows, loop guards, context compaction, crash fault injection, and custom `AgentStore` contracts in milliseconds with **zero credentials and zero network calls**.

## 1. Add Test Dependency

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-testkit</artifactId>
  <version>0.3.4</version>
  <scope>test</scope>
</dependency>
```

## 2. 7 Core Components

| Component | Purpose |
| --- | --- |
| `ScriptedModelScenario` | `ModelProvider` scripting multi-turn text deltas, tool calls, `LENGTH` truncation, and errors |
| `RecordingTool` | Records arguments, context, and cancellation state with configurable returns/faults |
| `ApprovalScenario` | Wraps `awaitSuspended`, `approveAll` / `denyAll`, and `submitInput` |
| `ManualClock` | Controllable `Clock` whose `advance(Duration)` jumps leases and approval timeouts instantly |
| `FaultInjectingStore` | Injects one-shot or persistent failures before/after any `RunCommit` |
| `AgentEventAssertions` | Event sequence assertions (`assertCompleted`, `assertNoDanglingToolCalls`, `assertOrder`) |
| `StoreContract` | JUnit 5 abstract contract suite verifying all 5 ports (including `RenewResult`, `CancelResult`, `RecoveryCursor`, `DueSuspensionCursor`, `RetentionBatchResult`) |

## 3. Quick Example: Deterministic Approval Flow Test

```java
ScriptedModelScenario scenario = new ScriptedModelScenario()
        .respondToolCall("call-1", "refund_order",
                JsonObject.builder().put("orderId", "ORD-1024").put("amount", 128).build())
        .respondText("Order ORD-1024 ", "refund of 128 completed.");

RecordingTool refundTool = RecordingTool.builder("refund_order")
        .description("Execute order refund")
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
    AgentRun<String> run = session.prompt("Refund order ORD-1024 for 128");

    ApprovalScenario approval = ApprovalScenario.of(session);
    approval.awaitSuspended(run.runId(), Duration.ofSeconds(5));
    approval.approveAll(run.runId(), "finance-alice", "Verified");

    assertThat(run.result().toCompletableFuture().join().state()).isEqualTo(RunState.COMPLETED);
    assertThat(refundTool.invocationCount()).isEqualTo(1);
}
```
