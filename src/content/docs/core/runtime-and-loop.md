---
title: 运行时、双层循环与事件体系
description: 深入理解 Ja 0.3.4 的 6 阶段 RunEngine、双队列机制、两阶段优雅 drain()、CostPolicy、PendingQueuePolicy 与 27 种事件协议。
---

<!-- @author kongweiguang -->

本页沿着一次用户请求的完整生命周期，讲透 Ja 核心运行时的四个支柱：**对象生命周期与优雅排空**、**Pi 双层循环与 6 阶段 `RunEngine`**、**多配置路由与运行治理**，以及**27 种类型化事件与权威交付协议（`REPLAY | LIVE`）**。

## 1. 核心对象与职责边界

```mermaid
flowchart TB
    RT["AgentRuntime (应用级单例 · 冻结配置)"]
    SS["AgentSession (按 SessionKey 隔离 · 单会话串行)"]
    RUN["AgentRun&lt;T&gt; (单次执行句柄)"]
    ED["EventDelivery (持久里程碑重放 + 实时流)"]
    REC["RunRecoveryScanner (崩溃接管 + 过期扫描)"]
    RT --> SS
    SS --> RUN
    RT --> ED
    RT --> REC
```

### 选对入口方法

| 你要实现什么 | 推荐 API | 返回值 |
| --- | --- | --- |
| 一次性脚本问答（无多轮会话） | `Ja.quickChat(model, prompt)` | `String` |
| 标准多轮对话 | `session.prompt(text)` / `session.prompt(userMessage)` | `AgentRun<String>` |
| 生产接口（带幂等键、Profile、覆盖选项） | `session.start(RunRequest.<T>builder()...build())` | `AgentRun<T>` |
| 按 Profile 默认值发起运行 | `session.startWithProfileDefaults(ProfileRunRequest.of(profileId, userMessage))` | `AgentRun<?>` |
| 强类型结构化提取（解码为 Java Record） | `session.promptStructured(userMessage, contract)` | `AgentRun<T>` |
| 查询历史或挂接已有运行 | `session.findRun(runId)` / `session.listRuns()` | `Optional<AgentRun<?>>` / `List<StoredRun>` |

### `RuntimeState` 与两阶段优雅排空（`drain`）

Ja 0.3.4 明确建模运行时生命周期状态机 **`RuntimeState`**：`RUNNING` → `DRAINING` → `CLOSING` → `CLOSED`。在 Kubernetes 滚动发版时，先调用 `runtime.drain(Duration)` 停止受理新运行并等待活跃执行段收敛，再执行 `close()`：

```java
import io.github.kongweiguang.ja.agent.run.DrainResult;
import java.time.Duration;

// RUNNING -> DRAINING -> CLOSING -> CLOSED
DrainResult drained = runtime.drain(Duration.ofSeconds(15));
runtime.close();
```

## 2. Pi 双层循环与 6 阶段 `RunEngine`

无论是一次新请求、HITL 审批恢复、子任务唤醒还是节点崩溃后的自动恢复，Ja 0.3.4 中的一切推进都收敛到同一个确定性状态机 **`RunEngine.advance(...)`**。

```mermaid
flowchart TD
    P1["1. PREPARE_TURN<br/>组装上下文 · 提示词分段 · 压缩"]
    P2["2. CALL_MODEL<br/>流式调用模型 · 重试 / 故障转移 / 超窗压缩"]
    D1{"含工具调用<br/>且非截断?"}
    P3["3. PREPARE_TOOLS<br/>Schema 校验 · Guardrail · beforeToolCall<br/>原子提交 PrepareToolBatch"]
    D2{"需要挂起?<br/>(审批/提问/子任务)"}
    SUSP["SUSPENDED<br/>零副作用释放租约"]
    P4["4. EXECUTE_TOOLS<br/>围栏校验 · 并行/串行执行<br/>原序落盘 ToolResult + 排空 SteeringQueue"]
    P5["5. FINALIZE_TURN<br/>结构化校验 / Steering / FollowUp 检查"]
    D3{"全部完成?"}
    P6["6. FINALIZE_RUN<br/>提交终态 · 释放租约 · 关闭事件流"]

    P1 --> P2 --> D1
    D1 -- 是 --> P3 --> D2
    D2 -- 是 --> SUSP
    D2 -- 否 --> P4 --> P1
    D1 -- 否 --> P5 --> D3
    D3 -- "否 (纠错或队列非空)" --> P1
    D3 -- 是 --> P6
```

### 双队列机制：`SteeringQueue` vs `FollowUpQueue`

Ja 借鉴 Pi 的双队列设计分离了中途纠偏与后续追加任务（`QueueDrainMode` 位于 **`io.github.kongweiguang.ja.agent.run.QueueDrainMode`**），并受 **`PendingQueuePolicy`** 有界保护（默认 **`64` 条 / `2 MiB`**）：

| 队列 | 调用 API | 触发时机 | 适用场景 |
| --- | --- | --- | --- |
| **Steering（即时引导）** | `session.steer(UserMessage)` | 当前工具批执行完毕、进入下一轮 `CALL_MODEL` 之前立即注入 | 用户中途补一句“只看华东区订单” |
| **Follow-up（追加任务）** | `session.followUp(UserMessage)` | 内层工具循环自然结束后、结束 `AgentRun` 之前排空 | “查完后顺便生成一份周报摘要” |

两个队列均支持 `QueueDrainMode.ONE_AT_A_TIME`（默认）和 `QueueDrainMode.ALL`。

### 截断禁执行与中止协议闭合

- **截断禁执行**：若模型返回 `StopReason.LENGTH`，或 Google Gemini 提前 EOF 缺少终态 `finishReason`（`C0200`），`RunEngine` **绝不执行**任何残缺工具调用，而是返回结构化错误提示交回模型修正。
- **中止协议闭合**：调用 `run.abort("user cancelled")` 或 `store.requestCancel(...)` 时，引擎取消打开的挂起批，并为所有未执行工具补齐中止态 `ToolResultMessage`；已派发但无法确认副作用的调用转为 `OUTCOME_UNKNOWN`。

## 3. `RunState` 状态流转与幂等 `RunRequest`

| 状态 | 类别 | 含义 |
| --- | --- | --- |
| `ACCEPTED` | 活跃 | 已持久化受理并写入初始条目，等待执行器认领 |
| `RUNNING` | 活跃 | 已被某节点持有 `ExecutionFence` 租约推进执行 |
| `SUSPENDED` | 阻塞 | 因工具审批、`ask_user` 提问或 `wait_subtasks` 挂起，已释放租约 |
| `OUTCOME_UNKNOWN` | 阻塞 | 存在无法确认副作用的外部工具调用，等待人工/系统核对账本 |
| `CANCEL_REQUESTED` | 活跃 | 已收到持久中止意图（租约继续续期），正在执行协议闭合清理 |
| `COMPLETED` | 终态 | 成功完成（文本或强类型 `result.value()` 就绪） |
| `CANCELLED` | 终态 | 已完成协议闭合的中止终态 |
| `FAILED` | 终态 | 因不可恢复错误、超预算、死循环终止或核对终止而失败 |

:::caution[处理 `C0409` (`RUN_ADMISSION_OUTCOME_UNKNOWN`)]
在 HTTP 写接口中，务必为每次请求传入稳定的 `operationKey`。如果 `session.start(...)` 抛出 `C0409`（`RUN_ADMISSION_OUTCOME_UNKNOWN`），代表入库结果未知，**绝不要换用新 `operationKey` 重试**，而应查询原 `operationKey` 对账。
:::

## 4. `RunProfile`、治理防线与 `CostPolicy`

```java
import io.github.kongweiguang.ja.agent.governance.CostPolicy;
import io.github.kongweiguang.ja.agent.governance.LoopGuardPolicy;
import io.github.kongweiguang.ja.agent.governance.PendingQueuePolicy;
import io.github.kongweiguang.ja.agent.governance.RunBudget;
import io.github.kongweiguang.ja.agent.profile.RunProfile;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import io.github.kongweiguang.ja.ai.model.ThinkingLevel;
import java.time.Duration;
import java.util.Set;

RunProfile auditorProfile = RunProfile.builder("finance-auditor", ModelRef.openAi("gpt-4.1"))
        .addCandidateModel(ModelRef.anthropic("claude-sonnet-4-5"))
        .systemPrompt("你是财务审计专家，只允许调用只读查询工具。")
        .allowedTools(Set.of("query_order", "query_ledger"))
        .defaultBudget(RunBudget.builder()
                .maxModelCalls(10)
                .maxToolCalls(20)
                .maxTotalTokens(80_000L)
                .maxActiveDuration(Duration.ofMinutes(3))
                .costPolicy(CostPolicy.REQUIRE_PRICING) // 设置 maxCost 时也会自动升级为 REQUIRE_PRICING
                .build())
        .loopGuardPolicy(LoopGuardPolicy.defaults())
        .thinkingLevel(ThinkingLevel.MEDIUM)
        .build();

PendingQueuePolicy queuePolicy = PendingQueuePolicy.defaults(); // 64 items, 2 MiB
```

| 防线 | 核心类型 | 默认行为 |
| --- | --- | --- |
| **运行预算与成本策略** | `RunBudget` + `CostPolicy` | 限制模型/工具调用数、Token、活跃时长、`deadline` 与 `maxCost`；设置 `maxCost` 时 `effectiveCostPolicy()` 自动升级为 `CostPolicy.REQUIRE_PRICING`，缺少定价即快速失败 |
| **死循环防护** | `LoopGuardPolicy` | 滑动窗口 `8`，重复 `3` 次或连续失败 `3` 次时先 `WarnAndSelfCorrect`，仍无改善则 `Terminate`（默认豁免 `ask_user` / `wait_subtasks`） |
| **并发准入控制** | `ExecutionAdmissionPolicy` | 全局最大并发运行 `64`、单租户 `16`、单运行并行工具 `4`、全局并行工具 `32`、许可获取超时 `10s`（支持 `tryAcquireRun(String)` 与引用计数清理） |
| **待处理队列上限** | `PendingQueuePolicy` | 默认 `64` 条消息 / `2 MiB` |

### 动态版本化 `RunProfile`、`AccessScope` 与 `ProfileCeiling`

Ja 0.3.4 将应用级共享基础设施（`AgentRuntime`）与动态不可变 Agent 定义（`RunProfile`）彻底解耦，支持纯动态模式（仅配置 `profileResolver(...)` 即可构建 `AgentRuntime`，无需静态默认模型或 Profile）：

- **`RunProfileResolver` & `InMemoryRunProfileRegistry`**：统一按 `(SessionKey, profileId)` 解析活跃定义，并按 `(version, expectedFingerprint)` 解析历史版本供恢复使用；`InMemoryRunProfileRegistry` 使用原子不可变快照、同版本不可变校验及租户 tombstone（防撤权后回退到全局 Profile）。
- **三态 `AccessScope`**：显式区分 `ALL` / `NONE` / `ONLY(ids)`（`only(Set.of())` 归一化为 `NONE`），彻底杜绝“撤销最后一个工具反而变成全放行”。
- **`ProfileCeiling` & 声明式 `ApprovalConstraints`**：Runtime 级全局上限可限制模型策略、工具/MCP `AccessScope`、预算、`maxTurns` 与审批约束；`ApprovalPolicy.tighten(ApprovalConstraints)` 只紧不松（必审工具取并集、超时取 `min`、强制保留 Runtime 的 `ApprovalArgumentProjector` 脱敏底线，并生成规范 SHA-256 `policyRevision`）。
- **作用域诊断**：静态 `validate()` / `describe()` 之外新增 `runtime.validateProfile(sessionKey, profileId)` 与 `runtime.describeProfile(sessionKey, profileId)`。

## 5. `AgentRuntime.Builder` 常用配置速查

| 方法 | 默认值 | 说明 |
| --- | --- | --- |
| `.model(ModelRef)` | 无（必填，除非通过 `profile` 提供） | 默认主模型 |
| `.store(AgentStore)` | `InMemoryAgentStore` | 持久化后端（Memory / JSONL / JDBC） |
| `.outputContract(OutputContract<?>)` | 空 | 预注册契约（跨进程重启恢复必填） |
| `.systemPrompt(String)` / `.promptSection(name, order, content)` | 空 | 基础系统提示词与有序提示词分段 |
| `.tool(AgentTool)` / `.toolsFromObject(Object)` | 空 | 注册编程式或 `@JaTool` 工具 |
| `.extension(AgentExtension)` | 空 | 挂载 MCP / Skills / Workspace 等扩展 |
| `.middleware(AgentMiddleware)` / `.operationalMetrics(...)` | 空 | 挂载中间件与 7 项实时运维指标 |
| `.budget(RunBudget)` / `.loopGuardPolicy(...)` / `.admissionPolicy(...)` | 见上表 | 预算、死循环与并发准入治理 |
| `.autoRecovery(boolean)` / `.recoveryInterval(Duration)` | `false` / `30s` | 后台崩溃恢复扫描器 |
| `.executingClaimLease(Duration)` / `.shutdownTimeout(Duration)` | `5m` / `5s`（Starter 为 `60s` / `15s`） | 执行租约与优雅关闭超时 |

## 6. 27 种 `AgentEvent` 与权威交付协议

Ja 将运行过程中的所有可观测事实建模为 `sealed interface AgentEvent`，共 **27 个不可变 Record**。除高频增量 `MessageDelta` 与 `ToolExecutionUpdate` 外，其余 **25 种均为持久化里程碑（`isMilestone() == true`）**。

| 分组 | 事件类型（`eventType` 线协议名） | 里程碑 |
| --- | --- | --- |
| **运行与轮次** | `RunStarted`、`TurnStarted`、`TurnEnd`、`RunCompleted`、`RunFailed` | 是 |
| **模型与消息流** | `ModelCallStarted`、`ModelCallEnded`、`MessageStart`、`MessageEnd`、`DraftReset` | 是 |
| **高频增量** | `MessageDelta`、`ToolExecutionUpdate` | **否** |
| **工具与未知结果** | `ToolExecutionStart`、`ToolExecutionEnd`、`ToolOutcomeUnknown`、`ToolOutcomeResolved` | 是 |
| **上下文与压缩** | `ContextUsageUpdated`、`ContextCompactionStarted`、`ContextCompactionEnded` | 是 |
| **挂起与恢复** | `SuspensionOpened`、`SuspensionItemResolved`、`RunSuspended`、`RunResumed` | 是 |
| **治理与协作** | `BudgetUpdated`、`LoopGuardTriggered`、`OutputCorrectionRequested`、`SubRunEnded` | 是 |

### `DeliveryMode` 与 `EventDeliveryOptions`

- 每帧携带三段游标 ID：`journalCursor:streamEpoch:liveSequence` 以及 **`deliveryMode: REPLAY | LIVE`**（`LiveRunEvent`）。
- 通过 `EventDeliveryOptions(subscriberBufferSize, replayPageSize, journalPollInterval, heartbeatInterval, maxSubscriptionLifetime)` 精细控制背压、分页与长连接寿命。
- `EventDelivery` 在重放时会自动越过历史上已恢复的 `run.suspended` 和 `tool.outcome_unknown` 里程碑，直到抵达当前权威 DB 状态。
