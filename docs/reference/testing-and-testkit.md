<!-- @author kongweiguang -->

# 确定性测试与 Testkit（`ja-agent-testkit`）

测试 AI Agent 最痛苦的往往是“依赖真实大模型 API、返回不可控、审批与超时难模拟、崩溃故障难复现”。Ja 1.0 专门提供 `test` scope 工具库 **`ja-agent-testkit`**，让你在 **零凭据、零网络、毫秒级耗时** 下，确定性验证工具编排、审批恢复、死循环保护、上下文压缩、数据库故障注入乃至自定义 `AgentStore` 契约。

## 1. 引入依赖

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-testkit</artifactId>
  <version>1.0.0</version>
  <scope>test</scope>
</dependency>
```

## 2. Testkit 7 大核心组件一览

| 组件 | 定位与解决的问题 |
| --- | --- |
| **`ScriptedModelScenario`** | 实现 `ModelProvider`，按剧本编排多轮文本分片、工具调用、`LENGTH` 截断、错误响应与请求断言 |
| **`RecordingTool`** | 实现 `AgentTool`，记录每次调用参数/上下文/时间戳/取消状态，支持按调用序号定制返回值、延迟或抛出故障 |
| **`ApprovalScenario`** | 封装等待挂起（`awaitSuspended`）、批量批准/拒绝（`approveAll` / `denyAll`）与表单输入提交（`submitInput`） |
| **`ManualClock`** | 可控 `Clock`（默认 `2026-01-01T00:00:00Z`），通过 `advance(Duration)` 瞬间推进租约到期、审批超时与重试时间，**告别 `Thread.sleep`** |
| **`FaultInjectingStore`** | 包装任意 `AgentStore`，可在指定 `RunCommit` 之前或之后精准注入一次性或持续性异常，确定性测试崩溃恢复与 `OUTCOME_UNKNOWN` |
| **`AgentEventAssertions`** | 流畅的事件序列断言（`assertCompleted`、`assertFailed`、`assertNoDanglingToolCalls`、`assertCompactionClosed`、`assertOrder`） |
| **`StoreContract`** | JUnit 5 抽象契约测试基类，一键验证自定义 `AgentStore` 实现是否满足全部 5 端口不变量 |

## 3. 实战示例 1：工具调用 + 审批挂起恢复 + 事件断言

```java
import static org.assertj.core.api.Assertions.assertThat;

import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.AgentSession;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.event.AgentEvent;
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.run.RunState;
import io.github.kongweiguang.ja.agent.testkit.AgentEventAssertions;
import io.github.kongweiguang.ja.agent.testkit.ApprovalScenario;
import io.github.kongweiguang.ja.agent.testkit.ManualClock;
import io.github.kongweiguang.ja.agent.testkit.RecordingTool;
import io.github.kongweiguang.ja.agent.testkit.ScriptedModelScenario;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import io.github.kongweiguang.ja.ai.spi.ProviderRegistry;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;

class RefundWorkflowTest {

    @Test
    void shouldSuspendForApprovalAndCompleteAfterFinanceApproves() throws Exception {
        // 1. 编排两轮确定性模型剧本：第 1 轮调 refund_order，第 2 轮总结结果
        ScriptedModelScenario scenario = new ScriptedModelScenario()
                .respondToolCall("call-1", "refund_order",
                        JsonObject.builder().put("orderId", "ORD-1024").put("amount", 128).build())
                .respondText("订单 ORD-1024 ", "已完成 128 元退款。");

        // 2. 构造可录制的审批工具
        RecordingTool refundTool = RecordingTool.builder("refund_order")
                .description("执行订单退款")
                .requiresApproval(true)
                .returnsText("refunded ORD-1024")
                .build();

        ManualClock clock = ManualClock.atDefaultEpoch();
        List<AgentEvent> captured = new CopyOnWriteArrayList<>();

        try (AgentRuntime runtime = Ja.agent()
                .model(ModelRef.mock("scripted"))
                .providerRegistry(new ProviderRegistry().register(scenario))
                .tool(refundTool)
                .clock(clock)
                .build()) {

            AgentSession session = runtime.openSession();
            AgentRun<String> run = session.prompt("给订单 ORD-1024 退款 128 元");

            try (AutoCloseable sub = run.events().onEvent(seq -> captured.add(seq.event()))) {
                // 3. 使用 ApprovalScenario 等待挂起并批准（批准前工具绝未执行）
                ApprovalScenario approval = ApprovalScenario.of(session);
                approval.awaitSuspended(run.runId(), Duration.ofSeconds(5));
                assertThat(refundTool.invocationCount()).isZero();

                approval.approveAll(run.runId(), "finance-alice", "核验通过");

                // 4. 验证完成结果与工具调用记录
                AgentResult<String> result = run.result().toCompletableFuture().join();
                assertThat(result.state()).isEqualTo(RunState.COMPLETED);
                assertThat(refundTool.invocationCount()).isEqualTo(1);
                scenario.assertRequestCount(2);

                // 5. 使用 AgentEventAssertions 校验事件顺序与无悬空工具调用
                AgentEventAssertions.assertThat(captured)
                        .assertCompleted()
                        .assertNoDanglingToolCalls()
                        .assertOrder(
                                AgentEvent.RunStarted.class,
                                AgentEvent.SuspensionOpened.class,
                                AgentEvent.RunSuspended.class,
                                AgentEvent.RunResumed.class,
                                AgentEvent.ToolExecutionStart.class,
                                AgentEvent.ToolExecutionEnd.class,
                                AgentEvent.RunCompleted.class);
            }
        }
    }
}
```

## 4. 实战示例 2：使用 `FaultInjectingStore` 复现提交故障

```java
import io.github.kongweiguang.ja.agent.store.command.RunCommit;
import io.github.kongweiguang.ja.agent.store.local.InMemoryAgentStore;
import io.github.kongweiguang.ja.agent.testkit.FaultInjectingStore;

FaultInjectingStore faultStore = new FaultInjectingStore(new InMemoryAgentStore(clock))
        .failOnceAfterCommit(
                commit -> commit instanceof RunCommit.RecordToolIntentRunning,
                () -> new RuntimeException("simulated pod crash after tool started"));
```

将 `faultStore` 传入 `.store(faultStore)` 后，即可精准模拟“工具已经进入 `RUNNING` 但结果尚未提交时节点突然崩溃”，再配合 `clock.advance(Duration.ofMinutes(6))` 与 `runtime.recoveryScanner().scanOnce()` 验证自动恢复或 `OUTCOME_UNKNOWN` 转换！

## 5. 实战示例 3：用 `StoreContract` 验收自定义 `AgentStore`

如果你基于 PostgreSQL、MongoDB、DynamoDB 或内部存储引擎实现了自己的 `AgentStore`，只需继承 `StoreContract` 即可一键获得涵盖全部 5 个子端口（会话树、分支、压缩、CAS、幂等、租约围栏、工具意图、挂起、日志游标、维护清理与多租户隔离）的完整 JUnit 5 契约套件：

```java
import io.github.kongweiguang.ja.agent.store.AgentStore;
import io.github.kongweiguang.ja.agent.testkit.StoreContract;

class MyCustomAgentStoreContractTest extends StoreContract {

    @Override
    protected AgentStore createStore() {
        return new MyCustomAgentStore(...);
    }

    @Override
    protected void closeStore(AgentStore target) {
        ((MyCustomAgentStore) target).close();
    }
}
```
