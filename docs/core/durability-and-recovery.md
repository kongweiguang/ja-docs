<!-- @author kongweiguang -->

# 持久化状态机、崩溃恢复与未知结果核对

在生产环境里，后端节点随时可能发版重启、OOM 或遭遇网络闪断。如果 Agent 正在调用一个写工具（例如发起退款、写入远端系统、在 Docker 容器里执行脚本）时进程崩溃了，系统怎么保证**既不丢失进度，又不重复执行有副作用的操作**？

Ja 1.0 通过 **统一 `AgentStore` 五端口**、**全工具批前置落盘（`PrepareToolBatch`）**、**租约围栏（`ExecutionFence`）**、**自动崩溃恢复扫描（`RunRecoveryScanner`）** 以及 **`OUTCOME_UNKNOWN` 人工账本核对**，构建了一套完整的持久化执行闭环。

## 1. 统一 `AgentStore` 五大端口

`AgentStore` 把 Agent 运行期间的所有持久状态组合为 5 个职责清晰的子端口，并在同一适配器事务边界内严格遵循加锁顺序 **`Session → Run → Checkpoint → Intent/Suspension → Journal`**，杜绝跨表死锁：

| 子端口 | 核心职责 | 关键方法 |
| --- | --- | --- |
| `SessionStore` | 会话树、分支、附件与子会话种子 | `create`、`readActive`、`readTree`、`branch`、`findAttachment`、`createSeededSession` |
| `RunExecutionStore` | 运行生命周期、租约抢占、原子提交与工具意图账本 | `start`、`claim`、`renew`、`commit(RunCommit)`、`findCheckpoint`、`findIntents`、`findRecoverable`、`admitChildRun` |
| `SuspensionStore` | 统一挂起批查询、决策提交、取消与超时扫描 | `findOpen`、`findBatch`、`submit`、`cancelOpen`、`findDue` |
| `RunEventJournal` | 里程碑事件持久化日志与游标分页 | `readAfter(runKey, afterCursor, limit)`、`highWatermark`、`snapshot` |
| `SessionMaintenanceStore` | 多租户会话列表、归档与物理清理 | `listSessions`、`listAllSessions`、`archive`、`purge` |

三种官方实现均共享 `RunTransitionRules` 与 `BatchClosureValidator` 纯校验规则，并通过同一套 `StoreContract` 契约测试：

- **`InMemoryAgentStore`**（`ja-agent-core`）：零外部依赖，适合单元测试与无状态短会话。
- **`JsonlAgentStore`**（`ja-agent-core`）：纯 JDK 本地目录 JSONL 持久化，按 SHA-256 分区，适合单机开发与轻量工具（注：每次提交全量重放并原子重写文件，高并发与多节点请使用 JDBC）。
- **`JdbcAgentStore`**（`ja-agent-store-jdbc`）：10 表事务关系型存储，面向多副本生产部署，详见 [JDBC 持久化](/integrations/jdbc-store)。

## 2. 9 种 `RunCommit` 与统一持久化工具批

`RunEngine` 对持久层的每一次状态推进都通过密封接口 **`RunCommit`** 提交，所有实现均保证**单事务原子性 + 租约与版本双校验**：

1. `AdvancePhase`：推进阶段与检查点。
2. `CommitModelResponse`：原子落盘模型响应消息、更新用量账本并记录里程碑。
3. **`PrepareToolBatch`（核心基石）**：**无论普通工具批还是需要审批/提问的挂起批，执行任何副作用之前都必须先原子落盘全部 `ToolIntent`（冻结参数、工具+环境指纹、`ReplayPolicy`、`executionKey`）与 `RunCheckpoint`（以及可选的 `SuspensionBatch`）**。
4. `RecordToolIntentRunning`：工具启动前将 `ToolIntent` 推进到 `RUNNING` 并校验租约。
5. `CommitToolIntentResult`：单个工具完成或异常后更新意图状态与结果。
6. `CommitToolBatch`：整批闭合后按模型原序落盘所有 `ToolResultMessage`，消费挂起批并推进到下一阶段。
7. `ResolveUnknownOutcome`：人工/外部系统核对未知结果账本后推进状态。
8. `CommitCompaction`：原子追加 `COMPACTION` 节点并更新检查点。
9. `FinishRun`：落盘终态结果、释放 `activeRunId` 写槽与租约。

::: tip 为什么“普通工具批”也要前置落盘 `ToolIntent`？
如果只在内存里记住准备执行的工具批，节点在工具执行一半时崩溃，恢复节点就无法知道“哪些工具已经跑过、哪些还没跑、哪些写操作可能已经发出”。统一的 `PrepareToolBatch` 消除了内存双轨，让每一个工具调用都有可审计、可恢复的持久化意图账本。
:::

## 3. 租约围栏（`ExecutionFence`）防脑裂

在多节点部署中，如果节点 A 发生长时间 GC 停顿导致租约过期，节点 B 可能接管了同一个 `AgentRun`。此时节点 A 恢复醒来，绝不能继续发起重复的外部调用。

Ja 通过 **`ExecutionFence(ownerId, generation, leaseUntil)`** 彻底防脑裂：
- 每次 `claim(...)` 抢占都会单调递增 `generation` 纪元号；
- 每次 `RunCommit` 与 `renew(...)` 都会比对当前持有的 `(ownerId, generation)` 是否仍与数据库一致；
- **副作用前硬阻断**：在 `EXECUTE_TOOLS` 阶段启动每个工具之前，引擎会先提交 `RecordToolIntentRunning`。一旦发现租约已丢失，直接抛出 **`IntentFenceLostException`**，不仅立即阻断当前工具启动，还会取消同批并行执行的其他兄弟任务，杜绝双写。

## 4. 自动崩溃恢复（`RunRecoveryScanner`）

开启 `autoRecovery(true)` 后，`AgentRuntime` 会启动后台 `RunRecoveryScanner`，按 `recoveryInterval`（默认 `30s`）周期性执行两件事：
1. 扫描租约已过期的活跃运行（`findRecoverable`），尝试以当前节点身份重新 `claim(...)` 获取新纪元租约，由 `RecoveryValidator` 校验检查点与工具意图完整性后，自动交回 `RunEngine` 续跑；
2. 扫描已到达 `expiresAt` 的待审批/待输入项（`findDue`），自动将其标记为 `EXPIRED` 并唤醒原运行继续收敛。

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import java.time.Duration;

AgentRuntime runtime = Ja.agent()
        .model(model)
        .store(jdbcAgentStore)
        .instanceId("pod-order-agent-01")           // 明确节点身份，便于排查租约归属
        .executingClaimLease(Duration.ofSeconds(60)) // 租约有效期
        .autoRecovery(true)                          // 开启后台自动崩溃恢复与过期扫描
        .recoveryInterval(Duration.ofSeconds(30))    // 扫描周期
        .build();
```

### 崩溃恢复时的工具意图判定规则

节点崩溃后重新接管一个处于 `EXECUTE_TOOLS` 阶段的运行，引擎会逐条检查批内每个 `ToolIntent` 的持久化状态（`ToolIntentState`）：

| 崩溃前 `ToolIntentState` | `ReplayPolicy` | 恢复动作 |
| --- | --- | --- |
| `SUCCEEDED` / `FAILED` / `REJECTED` / `CANCELLED` | 任意 | 已是终态，直接复用持久结果，不重复执行 |
| `PREPARED`（尚未启动副作用） | 任意 | 校验工具与环境指纹未漂移后，安全继续执行 |
| `RUNNING`（已启动，未写入结果） | `SAFE`（且未超重放上限、指纹未漂移） | 自动安全重放（`attempt + 1`） |
| `RUNNING`（已启动，未写入结果） | **`NEVER`**（有副作用的写操作） | **绝不自动重试！** 直接转为 `OUTCOME_UNKNOWN`，将运行状态置为 `RunState.OUTCOME_UNKNOWN` 并发出 `AgentEvent.ToolOutcomeUnknown` |

## 5. `OUTCOME_UNKNOWN` 与人工/系统账本核对

以下两种情况会把某个 `ToolIntent` 推进到 **`ToolIntentState.OUTCOME_UNKNOWN`**，并暂停整次运行等待核对：
1. 带有 `ReplayPolicy.NEVER` 的工具处于 `RUNNING` 时节点崩溃；
2. 远程或容器工具（例如 `ja-agent-sandbox-docker` 或自定义外部 RPC 工具）在请求已发出后发生超时或断连，无法确认远端副作用是否生效，主动抛出 **`ToolOutcomeUnknownException`**。

```text
ToolIntent 进入 OUTCOME_UNKNOWN ──▶ 发出 AgentEvent.ToolOutcomeUnknown ──▶ Run 暂停（释放租约）
                                                                                │
                                                 运维人员 / 对账服务查证下游真实结果 │
                                                                                ▼
                                          session.resolveUnknownOutcome(OutcomeResolutionRequest)
                                          ├─ CONFIRM_SUCCEEDED  → 写入确认结果，继续推进 Run
                                          ├─ CONFIRM_FAILED     → 写入失败结果交回模型，继续推进 Run
                                          ├─ AUTHORIZE_RETRY    → 显式授权重试一次该工具调用
                                          └─ TERMINATE_RUN      → 终止整次 Run（进入 FAILED 终态）
```

### 核对账本代码示例

```java
import io.github.kongweiguang.ja.agent.execution.intent.OutcomeDisposition;
import io.github.kongweiguang.ja.agent.execution.intent.OutcomeResolutionRequest;
import io.github.kongweiguang.ja.agent.run.RunKey;
import io.github.kongweiguang.ja.agent.store.command.CommitResult;
import io.github.kongweiguang.ja.agent.tool.ToolResult;

// 假设对账系统通过 executionKey 查询支付网关，确认这笔退款已经成功到账
OutcomeResolutionRequest resolution = new OutcomeResolutionRequest(
        new RunKey(session.key(), runId),
        batchId,
        callIndex,
        expectedRunRevision,                      // CAS 防并发冲突
        OutcomeDisposition.CONFIRM_SUCCEEDED,     // 4 种处置之一
        "ops-zhangsan",                           // 审计操作人
        "已核对支付网关流水 TX-20261222-889，确认退款成功",
        "resolve-op-" + batchId + "-" + callIndex,// 幂等键，防止重复提交
        ToolResult.text("{\"status\":\"REFUNDED\",\"txId\":\"TX-20261222-889\"}") // CONFIRM_SUCCEEDED / CONFIRM_FAILED 必填
);

CommitResult committed = session.resolveUnknownOutcome(resolution);
// 提交后：若同批不再有未知意图，框架会自动恢复并继续推进该 AgentRun！
```

::: warning 幂等与审计保障
- `CONFIRM_SUCCEEDED` 与 `CONFIRM_FAILED` 必须提供非空的 `confirmedResult`；`AUTHORIZE_RETRY` 与 `TERMINATE_RUN` 可传 `null`。
- `resolveUnknownOutcome` 支持按 `operationKey` 只读幂等重放，并会记录 `resolutionActor`、`resolutionReason` 与 `AgentEvent.ToolOutcomeResolved` 里程碑事件，完整保留合规审计线索。
:::
