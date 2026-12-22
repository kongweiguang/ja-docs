<!-- @author kongweiguang -->

# 运行时、双层循环与事件体系

本页沿着一次用户请求的完整生命周期，讲透 Ja 核心运行时的四个支柱：**对象生命周期**、**Pi 双层循环与 6 阶段 `RunEngine`**、**多配置路由与运行治理**，以及**27 种类型化事件与断线续传交付协议**。

## 1. 核心对象与职责边界

```text
AgentRuntime  (应用级单例，线程安全，持有冻结的 Provider、Store、扩展与治理策略)
  ├─ runtime.openSession(SessionKey) ──▶ AgentSession (按租户/用户/会话隔离，内部串行化执行)
  │    ├─ session.prompt / start / promptStructured ──▶ AgentRun<T> (单次执行句柄)
  │    ├─ session.steer / followUp                  ──▶ 运行中插话与追加任务队列
  │    ├─ session.openSuspension / submitSuspension ──▶ 人工审批与表单提问恢复
  │    └─ session.branch / compact / readTree       ──▶ 树形历史操作与压缩
  ├─ runtime.eventDelivery() ──▶ EventDelivery (统一持久里程碑重放 + 实时事件流分发)
  └─ runtime.recoveryScanner() ──▶ RunRecoveryScanner (崩溃租约接管与自动恢复)
```

### 选对入口方法

| 你要实现什么 | 推荐 API | 返回值 |
| --- | --- | --- |
| 一次性脚本问答（无多轮会话） | `Ja.quickChat(model, prompt)` | `String` |
| 标准多轮对话 | `session.prompt(text)` / `session.prompt(userMessage)` | `AgentRun<String>` |
| 生产接口（带幂等键、Profile、覆盖选项） | `session.start(RunRequest.<T>builder()...build())` | `AgentRun<T>` |
| 强类型结构化提取（解码为 Java Record） | `session.promptStructured(userMessage, contract)` | `AgentRun<T>` |
| 查询历史或挂接已有运行 | `session.findRun(runId)` / `session.listRuns()` | `Optional<AgentRun<?>>` / `List<StoredRun>` |

## 2. Pi 双层循环与 6 阶段 `RunEngine`

无论是一次新请求、HITL 审批恢复、子任务唤醒还是节点崩溃后的自动恢复，Ja 1.0 中的一切推进都收敛到同一个确定性状态机 **`RunEngine.advance(...)`**。

### 6 阶段执行状态机

```text
                ┌───────────────────── 外层循环：FollowUpQueue 排空 ──────────────────────┐
                ▼                                                                       │
       [1. PREPARE_TURN]  组装上下文（System/PromptSection/ContextContributor/历史/压缩）  │
                │                                                                       │
                ▼                                                                       │
       [2. CALL_MODEL]    流式调用模型，遇到网络/超窗按策略重试、故障转移或应急压缩           │
                │                                                                       │
         ┌──────┴───────────────────────┐                                               │
         │ 有工具调用 (且非 LENGTH 截断)  │ 无工具调用（纯文本 / 结构化输出完成）              │
         ▼                              ▼                                               │
  [3. PREPARE_TOOLS]             [5. FINALIZE_TURN]                                     │
    校验参数、执行 ToolGuardrail、      ├─ 结构化输出校验失败且未超限 → 注入纠错提示回到 [1] │
    beforeToolCall、检查强制审批、      ├─ 仍有待消费的 Steering/FollowUp → 回到 [1] ──────┘
    原子提交 PrepareToolBatch          └─ 全部完成
         │                                     │
    ┌────┴────────────────┐                    ▼
    │ 需要审批/提问/等子任务 │ 无需挂起     [6. FINALIZE_RUN]
    ▼                     ▼                提交终态、释放租约、关闭事件流
 [SUSPENDED]       [4. EXECUTE_TOOLS]
 释放租约等待恢复    虚拟线程并行(或串行)执行
                   按模型原序提交 ToolResult
                   排空 SteeringQueue ──▶ 回到 [1. PREPARE_TURN]
```

### 双队列机制：`SteeringQueue` vs `FollowUpQueue`

当一个长程 Agent 正在执行多步工具调用时，用户常常需要中途纠正方向或追加后续任务。Ja 借鉴 Pi 的双队列设计将其清晰分离：

| 队列 | 调用 API | 触发时机 | 适用场景 |
| --- | --- | --- | --- |
| **Steering（即时引导）** | `session.steer(UserMessage)` | 当前工具批执行完毕、即将进入下一轮 `CALL_MODEL` 之前立即注入 | 用户发现 Agent 查错方向，中途打断补一句“只看华东区订单” |
| **Follow-up（追加任务）** | `session.followUp(UserMessage)` | 内层工具循环自然结束后，在真正结束 `AgentRun` 之前排空 | 用户提前排好下一项任务“查完后顺便生成一份周报摘要” |

两个队列均支持配置 `QueueDrainMode`：
- `QueueDrainMode.ONE_AT_A_TIME`（默认）：每次只取出 1 条消息进入下一轮，避免多条指令混杂。
- `QueueDrainMode.ALL`：一次性合并取出队列中全部待处理消息。

### 截断禁执行与中止协议闭合

- **截断禁执行**：若模型因输出长度达到上限返回 `StopReason.LENGTH`，即使响应中混有残缺的 `ToolCall`，`RunEngine` 也**绝不执行**任何工具，而是生成结构化错误交回模型重新拆分任务。
- **中止协议闭合**：调用 `run.abort("user cancelled")` 时，引擎会自动取消打开的挂起批，并为所有尚未执行的工具调用补齐中止态 `ToolResultMessage`；已派发且无法确认副作用的远程/容器调用会转入 `OUTCOME_UNKNOWN`，保证会话树绝不留下悬空 `toolCall`。

## 3. `RunState` 状态流转与幂等 `RunRequest`

每次运行的生命周期状态由 `RunState` 枚举精确刻画：

| 状态 | 类别 | 含义 |
| --- | --- | --- |
| `ACCEPTED` | 活跃 | 已持久化受理并写入初始条目，等待执行器认领 |
| `RUNNING` | 活跃 | 已被某节点持有 `ExecutionFence` 租约推进执行 |
| `SUSPENDED` | 阻塞 | 因工具审批、`ask_user` 提问或 `wait_subtasks` 挂起，已释放租约 |
| `OUTCOME_UNKNOWN` | 阻塞 | 存在无法确认副作用的外部工具调用，等待人工/系统核对账本 |
| `CANCEL_REQUESTED` | 活跃 | 已收到中止指令，正在执行协议闭合清理 |
| `COMPLETED` | 终态 | 成功完成（文本或强类型 `result.value()` 就绪） |
| `CANCELLED` | 终态 | 已完成协议闭合的中止终态 |
| `FAILED` | 终态 | 因不可恢复错误、超预算、死循环终止或核对终止而失败 |

### 生产推荐：为每次请求传入 `operationKey`

在 HTTP 写接口上，客户端可能因为网络超时自动重试。通过 `RunRequest.builder().operationKey(...)` 绑定客户端幂等键后，同一会话内携带相同 `operationKey` 与相同请求指纹的重试会**直接返回已有 `AgentRun`**，绝不会重复触发大模型调用或工具副作用：

```java
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.run.RunRequest;

AgentRun<String> run = session.start(RunRequest.<String>builder()
        .text("汇总今天 10 笔大额退款并标出异常项")
        .operationKey("ui-msg-9f81c2")
        .profileId("finance-auditor") // 可选：切换到指定的 RunProfile
        .build());
```

## 4. `RunProfile` 多角色配置与治理防护

### `RunProfile` 与 `TurnPlanner`

在复杂应用中，同一个 `AgentRuntime` 往往需要服务不同角色（例如“只读客服”、“财务审核员”、“代码分析师”）。你可以预注册多个 `RunProfile`，在发起运行或派生子任务时按 `profileId` 切换：

```java
import io.github.kongweiguang.ja.agent.governance.LoopGuardPolicy;
import io.github.kongweiguang.ja.agent.governance.RunBudget;
import io.github.kongweiguang.ja.agent.profile.RunProfile;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import io.github.kongweiguang.ja.ai.model.ThinkingLevel;
import java.time.Duration;
import java.util.Set;

RunProfile auditorProfile = RunProfile.builder("finance-auditor", ModelRef.openAi("gpt-4.1"))
        .displayName("财务审计助手")
        .addCandidateModel(ModelRef.anthropic("claude-sonnet-4-5")) // 备用模型
        .systemPrompt("你是财务审计专家，只允许调用只读查询工具，禁止直接发起资金操作。")
        .allowedTools(Set.of("query_order", "query_ledger"))       // 工具白名单
        .defaultBudget(RunBudget.builder()
                .maxModelCalls(10)
                .maxToolCalls(20)
                .maxTotalTokens(80_000L)
                .maxActiveDuration(Duration.ofMinutes(3))
                .build())
        .loopGuardPolicy(LoopGuardPolicy.defaults())
        .thinkingLevel(ThinkingLevel.MEDIUM)
        .build();

AgentRuntime runtime = Ja.agent()
        .profile(auditorProfile)
        .defaultProfile("finance-auditor")
        .build();
```

如果需要更细粒度的“每轮动态决策”（例如根据当前轮次动态切换大小模型或动态收缩可见工具集），可以实现 `TurnPlanner` 注入到 `AgentRuntime.Builder.turnPlanner(...)`，每轮返回定制的 `TurnPlan(selectedModel, visibleTools, turnInstruction, thinkingLevel, cachePolicy)`。

### 三道生产治理防线

| 防线 | 核心配置类型 | 作用与默认行为 |
| --- | --- | --- |
| **运行预算** | `RunBudget` + `RunAccounting` | 限制 `maxModelCalls`、`maxToolCalls`、`maxInputTokens`、`maxOutputTokens`、`maxTotalTokens`、`maxActiveDuration`、`deadline` 与 `maxCost`（需配 `CostEstimator`）；超限即中止并上报。默认 `RunBudget.unlimited()`。 |
| **死循环防护** | `LoopGuardPolicy` | 在滑动窗口（默认 `windowSize = 8`）内检测重复相同工具调用（`repeatThreshold = 3`）或连续工具报错（`consecutiveFailureThreshold = 3`），先发出 `WarnAndSelfCorrect` 注入纠正提示，仍无改善则 `Terminate`。默认豁免 `ask_user`、`wait_subtasks`。 |
| **并发准入控制** | `ExecutionAdmissionPolicy` | 保护系统不被突发流量打垮：默认全局最大并发运行 `64`、单租户 `16`、单运行并行工具 `4`、全局并行工具 `32`、许可获取超时 `10s`。 |

## 5. `AgentRuntime.Builder` 常用配置速查

| 方法 | 默认值 | 说明 |
| --- | --- | --- |
| `.model(ModelRef)` | 无（必填，除非通过 `profile` 提供） | 默认主模型 |
| `.store(AgentStore)` | `InMemoryAgentStore` | 持久化后端（Memory / JSONL / JDBC） |
| `.systemPrompt(String)` / `.promptSection(name, order, content)` | 空 | 基础系统提示词与有序提示词分段 |
| `.tool(AgentTool)` / `.toolsFromObject(Object)` | 空 | 注册编程式或 `@JaTool` 工具 |
| `.extension(AgentExtension)` | 空 | 挂载 MCP / Skills / Workspace 等扩展 |
| `.middleware(AgentMiddleware)` / `.guardrail(ToolGuardrail)` | 空 | 挂载拦截中间件与工具守卫 |
| `.contextContributor(ContextContributor)` | 空 | 动态每轮上下文贡献者 |
| `.budget(RunBudget)` / `.loopGuardPolicy(...)` / `.admissionPolicy(...)` | 见上表 | 预算、死循环与并发准入治理 |
| `.toolExecutionPolicy(ToolExecutionPolicy)` | `30s`, `PARALLEL`, 并发 8, 重放 1 | 工具超时、并发模式与安全重放次数 |
| `.compaction(ContextPolicy, CompactionStrategy)` | 128k 窗口 / 80% 阈值 | 三层渐进上下文压缩配置 |
| `.approvalPolicy(ApprovalPolicy)` | 24h 超时 / `v1` | HITL 审批策略与必审工具列表 |
| `.subRunPolicy(SubRunPolicy)` / `.enableSubtaskTool(boolean)` | 深度 2 / 并发 4 / 工具默认 `false` | 子任务准入与内置委派工具 |
| `.enableAskUserTool(boolean)` | **`true`** | 是否启用内置 `ask_user` 表单提问工具 |
| `.autoRecovery(boolean)` / `.recoveryInterval(Duration)` | `false` / `30s` | 后台崩溃恢复扫描器 |
| `.executingClaimLease(Duration)` / `.shutdownTimeout(Duration)` | `5m` / `5s`（Starter 为 `60s` / `15s`） | 执行租约与优雅关闭超时 |

## 6. 27 种 `AgentEvent` 事件体系与断线续传

Ja 将运行过程中的所有可观测事实建模为 `sealed interface AgentEvent`，共 **27 个不可变 Record**。除高频流式增量 `MessageDelta` 和 `ToolExecutionUpdate` 外，其余 **25 种事件均为持久化里程碑（`isMilestone() == true`）**，会写入 `RunEventJournal` 供断线重放。

| 分组 | 事件类型（`eventType` 线协议名） | 里程碑 | 说明 |
| --- | --- | --- | --- |
| **运行与轮次** | `RunStarted` (`run.started`)、`TurnStarted` (`turn.started`)、`TurnEnd` (`turn.end`)、`RunCompleted` (`run.completed`)、`RunFailed` (`run.failed`) | 是 | 运行与每轮推理的起止边界 |
| **模型与消息流** | `ModelCallStarted` (`model.call_started`)、`ModelCallEnded` (`model.call_ended`)、`MessageStart` (`message.start`)、`MessageEnd` (`message.end`)、`DraftReset` (`draft.reset`) | 是 | 模型请求耗时、Token 用量与重试/故障转移前的草稿重置 |
| **高频增量** | `MessageDelta` (`message.delta`)、`ToolExecutionUpdate` (`tool.execution_update`) | **否** | 实时文本/思考/工具参数增量与长耗时工具中间进度（仅实时推送，不落库） |
| **工具与未知结果** | `ToolExecutionStart` (`tool.execution_start`)、`ToolExecutionEnd` (`tool.execution_end`)、`ToolOutcomeUnknown` (`tool.outcome_unknown`)、`ToolOutcomeResolved` (`tool.outcome_resolved`) | 是 | 工具执行全生命周期及远程副作用未知的核对事件 |
| **上下文与压缩** | `ContextUsageUpdated` (`context.usage_updated`)、`ContextCompactionStarted` (`context.compaction_started`)、`ContextCompactionEnded` (`context.compaction_ended`) | 是 | 上下文占用率变化与压缩结果 |
| **挂起与恢复** | `SuspensionOpened` (`suspension.opened`)、`SuspensionItemResolved` (`suspension.item_resolved`)、`RunSuspended` (`run.suspended`)、`RunResumed` (`run.resumed`) | 是 | 审批、表单提问与子任务等待的挂起及恢复 |
| **治理与协作** | `BudgetUpdated` (`budget.updated`)、`LoopGuardTriggered` (`loop_guard.triggered`)、`OutputCorrectionRequested` (`output.correction_requested`)、`SubRunEnded` (`sub_run.ended`) | 是 | 预算更新、死循环干预、结构化自纠错与子任务结束 |

### `EventDelivery` 与三段游标续传协议

在生产 Web 服务中，推荐使用 `runtime.eventDelivery()`（或 Spring Boot / Solon Starter 封装好的 `AgentSseBridge`）对外推送事件：
- 每帧携带三段游标 ID：`journalCursor:streamEpoch:liveSequence`（例如 `12:1:0` 或 `12:1:5`）；
- 打开连接时严格执行 **先订阅实时通道、再分页重放持久日志、自动去重后无缝切换实时流**；
- 订阅者队列溢出或服务重启导致 `streamEpoch` 变化时，会下发显式 `stream.gap` 帧，前端收到后拉取一次运行快照即可恢复完全一致的 UI 状态。
