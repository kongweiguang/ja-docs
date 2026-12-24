---
title: 持久化状态机与崩溃恢复
description: 深入理解 AgentStore 五端口、9 种 RunCommit、ExecutionFence 租约续期、耐久取消 CancelResult、分页恢复游标与 OUTCOME_UNKNOWN 核对闭环。
---

<!-- @author kongweiguang -->

Ja 0.3.4 通过 **统一 `AgentStore` 五端口**、**全工具批前置落盘（`PrepareToolBatch`）**、**租约围栏（`ExecutionFence`）**、**耐久取消（`CancelResult`）**、**自动崩溃恢复扫描（`RunRecoveryScanner`）** 以及 **`OUTCOME_UNKNOWN` 人工账本核对**，确保多节点重启或网络闪断时既不丢进度、也不重复执行副作用。

## 1. 统一 `AgentStore` 五大端口

所有适配器在同一事务内严格按 **`Session → Run → Checkpoint → Intent/Suspension → Journal`** 顺序加锁，彻底消除死锁：

| 子端口 | 核心职责 | 关键方法 |
| --- | --- | --- |
| `SessionStore` | 会话树、分支、附件与子会话种子 | `create`、`readActive`、`readTree`、`branch`、`findAttachment`、`createSeededSession` |
| `RunExecutionStore` | 运行生命周期、租约抢占、耐久取消、分页恢复与原子提交 | `start`、`claim`、`renew -> RenewResult`、`requestCancel -> CancelResult`、`findRunStatuses`、`findRecoverable(..., RecoveryCursor)`、`commit(RunCommit)`、`admitChildRun` |
| `SuspensionStore` | 统一挂起批查询、决策提交、取消与游标到期扫描 | `findOpen`、`findBatch`、`submit`、`cancelOpen`、`findDue(..., DueSuspensionCursor)` |
| `RunEventJournal` | 里程碑事件持久化日志与游标分页 | `readAfter`、`highWatermark`、`snapshot` |
| `SessionMaintenanceStore` | 多租户会话列表、归档与分批清理 | `listSessions`、`listAllSessions`、`archive`、`purge`、`purgeArchivedSessionsBefore(Instant, int) -> RetentionBatchResult` |

## 2. 9 种 `RunCommit` 与统一持久化工具批

1. `AdvancePhase`：推进阶段与检查点。
2. `CommitModelResponse`：原子落盘模型响应、用量账本与里程碑（`CommitResult.appendedEvents`）。
3. **`PrepareToolBatch`**：执行任何副作用前原子落盘全部 `ToolIntent`（冻结参数、指纹、`ReplayPolicy`、`executionKey`）与 `RunCheckpoint`（及可选 `SuspensionBatch`）。
4. `RecordToolIntentRunning`：启动前将意图推进至 `RUNNING` 并校验租约。
5. `CommitToolIntentResult`：单工具完成或异常后更新意图结果。
6. `CommitToolBatch`：整批闭合后按模型原序落盘 `ToolResultMessage`。
7. `ResolveUnknownOutcome`：人工/系统核对未知结果账本后推进状态。
8. `CommitCompaction`：原子追加 `COMPACTION` 节点。
9. `FinishRun`：落盘终态结果、释放 `activeRunId` 写槽与租约。

## 3. 租约围栏（`ExecutionFence`）与耐久取消（`CancelResult`）

在 Ja 0.3.4 中，租约续期与取消指令都是持久化状态：

- **`renew(...)` 返回 `RenewResult`**：包含 `LeaseStatus` 枚举 **`RENEWED` | `CANCEL_REQUESTED` | `FENCE_LOST`**。在 `CANCEL_REQUESTED` 期间，引擎仍会持续续期租约，允许已确认的非 `SAFE` 工具结果落盘并安全完成协议闭合。
- **`store.requestCancel(CancelRequest)` 返回 `CancelResult`**：包含 `state`、`newlyRequested`、`terminal`。**切勿假设调用返回后就已经进入终态 `CANCELLED`**——必须分别处理 `CANCEL_REQUESTED` 与 `CANCELLED`！

### 版本化 Profile 恢复与热更新幂等（Ja 0.3.4）

- **历史定义与当前授权分离校验**：`RecoveryValidator` 先通过 `resolveForRecovery(sessionKey, profileId, version, fingerprint)` 校验冻结的 v2/v3 历史定义，再单独调用 `resolve(sessionKey, profileId)` 验证当前 active 授权与 `ProfileCeiling`；因此仅修改 Prompt 发布 v2 不会打断 v1 挂起恢复，但删除 Profile 或撤销模型/工具/MCP 权限会立刻 fail-closed。
- **暂态故障可重试**：当 `RunProfileResolver` 抛出可重试 `JaException` 时，恢复验证返回非终态 `PROFILE_RESOLVER_UNAVAILABLE`，等待恢复扫描器重试。
- **热更新幂等与零 DDL 兼容**：新准入通过 `RunFingerprints.callerRequest(...)` / `callerChild(...)` 区分调用方请求意图与 Profile 版本，热更新 v1 → v2 后使用相同 `operationKey` 重试仍返回原 Run；`StoreRecordCodec` 兼容读取旧 v2 JSON 快照并按 v2 指纹校验，无需改动 JDBC 表结构。

```java
import io.github.kongweiguang.ja.agent.store.CancelRequest;
import io.github.kongweiguang.ja.agent.store.CancelResult;

CancelResult cancel = store.requestCancel(
        new CancelRequest(runKey, "cancel-op-1", "operator-alice", "user requested cancel"));
if (!cancel.terminal()) {
    // 仍处于 CANCEL_REQUESTED，等待后台执行段完成协议闭合
}
```

## 4. 自动崩溃恢复（`RunRecoveryScanner`）与游标稳定性

开启 `autoRecovery(true)` 后，`RunRecoveryScanner` 通过 **`RecoveryCursor`** 稳定分页扫描可恢复运行，每次 `claim` 前刷新 `clock.instant()`，并将轻量级到期审批扫描（**`DueSuspensionCursor`**）与重型恢复扫描解耦。

> **启动扫描说明**：即使 `autoRecovery` 设为 `false`，`AgentRuntime` 启动时也会调用 `reconcileOpenChildWaits()` 扫描 `store.listAllSessions(128, offset)` 以检查遗留的 `SUSPENDED` 子任务等待。

### 崩溃恢复时的工具意图判定规则

| 崩溃前 `ToolIntentState` | `ReplayPolicy` | 恢复动作 |
| --- | --- | --- |
| `SUCCEEDED` / `FAILED` / `REJECTED` / `CANCELLED` | 任意 | 直接复用持久结果，不重复执行 |
| `PREPARED` | 任意 | 校验指纹未漂移后继续执行 |
| `RUNNING` | `SAFE`（未超重放上限、指纹未漂移） | 安全重放（`attempt + 1`） |
| `RUNNING` | **`NEVER`** | **绝不自动重试！** 转为 `OUTCOME_UNKNOWN` 并暂停运行 |

## 5. `OUTCOME_UNKNOWN` 与账本核对闭环

```mermaid
flowchart LR
    U["ToolIntent 进入 OUTCOME_UNKNOWN<br/>(发出 ToolOutcomeUnknown · 释放租约)"]
    C["运维 / 对账服务查证下游真实状态"]
    R["session.resolveUnknownOutcome(OutcomeResolutionRequest)"]
    D1["CONFIRM_SUCCEEDED / CONFIRM_FAILED<br/>写入确认结果并继续推进 Run"]
    D2["AUTHORIZE_RETRY<br/>显式授权重试一次"]
    D3["TERMINATE_RUN<br/>终止 Run (FAILED)"]
    U --> C --> R
    R --> D1
    R --> D2
    R --> D3
```

并行工具批中只要仍有未核对的 `OUTCOME_UNKNOWN` 意图，整批就会保持 `OUTCOME_UNKNOWN` 状态；当取消指令与 `OUTCOME_UNKNOWN` 同时存在时，系统绝不会静默重放副作用。

```java
import io.github.kongweiguang.ja.agent.execution.intent.OutcomeDisposition;
import io.github.kongweiguang.ja.agent.execution.intent.OutcomeResolutionRequest;
import io.github.kongweiguang.ja.agent.run.RunKey;
import io.github.kongweiguang.ja.agent.tool.ToolResult;

OutcomeResolutionRequest resolution = new OutcomeResolutionRequest(
        new RunKey(session.key(), runId),
        batchId,
        callIndex,
        expectedRunRevision,
        OutcomeDisposition.CONFIRM_SUCCEEDED,
        "ops-zhangsan",
        "已核对支付网关流水 TX-20261222-889，确认退款成功",
        "resolve-op-" + batchId + "-" + callIndex,
        ToolResult.text("{\"status\":\"REFUNDED\",\"txId\":\"TX-20261222-889\"}"));
session.resolveUnknownOutcome(resolution);
```
