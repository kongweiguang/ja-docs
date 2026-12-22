<!-- @author kongweiguang -->

# 子任务协作（Sub-run）

面对复杂任务（例如“同时调研三个不同模块的日志并汇总根因”或“把安全审查委派给只读审计 Profile”），把所有推理过程塞进单个会话上下文会导致提示词迅速膨胀、角色职责混乱。

Ja 1.0 原生支持**子任务协作（Sub-run）**：从父运行派生出拥有独立会话 ID 和冻结上下文种子的子运行，受深度、并发数、工具白名单与附件继承策略严格约束，并同时支持**代码显式编排**、**模型自主委派**与 **`AgentAsTool` 专家封装**三种模式。

## 1. 核心机制与隔离模型

```text
父会话 (tenant-acme / user-42 / parent-session)  ──▶  父 Run (depth = 0)
        │
        ├─ 捕获 InitialContextSeed（冻结快照：sourceSessionVersion, tipEntryId, messages, backgroundSummary）
        ├─ 原子准入检查（store.admitChildRun：校验 maxDepth、maxConcurrentChildren，防并发超发）
        ▼
子会话 (tenant-acme / user-42 / child-session-xxx) ──▶  子 Run (depth = 1, 可指定独立 RunProfile & OutputContract)
        │
        ▼ 子 Run 结束
  发出 AgentEvent.SubRunEnded，若父 Run 处于 CHILD_WAIT 挂起则自动唤醒并回传 ChildWaitResult
```

关键隔离特性：
- **同租户、独立会话树**：子运行严格继承父会话的 `(tenantId, userId)`，但拥有全新的 `childSessionId`，子运行的工具调用和中间推理不会污染父会话历史，只把最终结果摘要（或强类型 `value`）带回父运行。
- **持久化准入控制**：`SubRunPolicy` 的深度和并发限制是在 `AgentStore.admitChildRun(...)` 事务中强校验的，即使多节点并发委派也不会突破上限。

## 2. 三种使用模式

### 模式 A：代码显式编排（`session.spawnChild` & `waitForChildren`）

适合你在 Java 业务代码中清晰控制多路并行拆分与汇总（甚至可以让子任务返回强类型 `OutputContract<T>`）：

```java
import io.github.kongweiguang.ja.agent.output.OutputContracts;
import io.github.kongweiguang.ja.agent.subrun.ChildRunHandle;
import io.github.kongweiguang.ja.agent.subrun.ChildRunRequest;
import io.github.kongweiguang.ja.agent.subrun.ChildRunResult;
import io.github.kongweiguang.ja.agent.suspension.ChildWaitResult;
import java.time.Duration;
import java.util.List;

// 1. 派生隔离的子任务（inheritContext = false，不携带父对话历史）
ChildRunHandle<String> childA = session.spawnChild(
        parentRunId,
        ChildRunRequest.isolated("排查支付网关近一小时的超时异常并总结 3 条根因"));

// 2. 指定专家 RunProfile 与结构化输出契约
record SecurityAudit(boolean passed, String summary) {}

ChildRunHandle<SecurityAudit> childB = session.spawnChild(
        parentRunId,
        ChildRunRequest.<SecurityAudit>builder()
                .profileId("security-auditor")
                .task("审查本次变更涉及的 SQL 与权限配置")
                .backgroundSummary("变更范围仅限订单退款模块")
                .inheritContext(true)
                .output(OutputContracts.forRecord("security_audit_v1", SecurityAudit.class))
                .build());

// 3. 等待单个结果或批量等待多个子任务
ChildRunResult<String> resA = childA.result().toCompletableFuture().join();
System.out.println("子任务 A 摘要: " + resA.summaryText());

ChildWaitResult batchWait = session.waitForChildren(
        parentRunId,
        List.of(childA.childRunKey(), childB.childRunKey()),
        true,                    // requireAll=true：等待全部完成；false：任一完成即返回
        Duration.ofMinutes(2));
```

### 模式 B：让模型自主委派（`enableSubtaskTool(true)`）

在 `AgentRuntime.Builder` 中调用 `.enableSubtaskTool(true)`（或在配置文件设置 `ja.agent.subrun.enable-subtask-tool=true`），框架会自动向模型注册 4 个内置协作工具：

| 工具名 | 参数 | `ReplayPolicy` | 作用 |
| --- | --- | --- | --- |
| `delegate_subtask` | `task`（必填）、`profileId`、`backgroundSummary`、`inheritContext` | `NEVER` | 异步派生一个子任务并立即返回 `childRunId` 与 `childSessionId` |
| `get_subtask_result` | `childRunId`（必填）、`childSessionId` | `SAFE` | 非阻塞查询指定子任务的当前状态与产出 |
| `wait_subtasks` | `childRunIds`（1..32 项）、`requireAll`（默认 `true`）、`timeoutSeconds`（默认 `30`，范围 `0..3600`） | `SAFE` | 触发统一 `CHILD_WAIT` 挂起释放租约，待子任务完成或超时后自动唤醒父运行 |
| `cancel_subtask` | `childRunId`（必填）、`reason` | `SAFE` | 取消仍在运行中的子任务 |

::: tip `wait_subtasks` 不会白白占用线程池
调用 `wait_subtasks` 时，父运行不会在虚拟线程里死等，而是通过 `SuspensionBatch` 进入 `CHILD_WAIT` 挂起状态并释放执行租约。子任务完成后，运行时内部通过 `SuspensionService` 自动唤醒父运行继续推理，即使跨节点部署也能可靠接力。
:::

### 模式 C：将专家 Profile 封装成工具（`AgentAsTool`）

如果你希望主 Agent 像调用普通同步工具一样直接调用某个专职子 Agent（例如“SQL 专家”或“代码评审员”），可使用 `AgentAsTool`：

```java
import io.github.kongweiguang.ja.agent.subrun.AgentAsTool;
import java.time.Duration;

// 将已注册的 "sql-expert" Profile 封装成工具 agent_sql-expert（默认超时 60s，隔离上下文）
AgentTool sqlExpertTool = AgentAsTool.builder("sql-expert")
        .description("将复杂的数据库慢查询分析任务委派给 SQL 专家子 Agent")
        .timeout(Duration.ofSeconds(90))
        .build();
```

## 3. 安全与资源准入控制（`SubRunPolicy`）

为防止子任务无限递归或扇出打爆模型配额，务必通过 `SubRunPolicy` 设定边界：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `maxDepth` | `2` | 允许的最大嵌套深度（父为 `0`，子为 `1`，孙为 `2`）；设为 `0` 即禁用 |
| `maxConcurrentChildren` | `4` | 单个父运行同时处于活跃状态的最大子任务数 |
| `inheritAttachments` | `false` | 继承父上下文时是否一并复制多模态附件引用（默认关闭以控成本） |
| `allowedTools` | `Set.of()`（空表示不额外限制） | 限制子任务允许调用的工具白名单（与 Profile 工具白名单取交集） |

```java
import io.github.kongweiguang.ja.agent.subrun.SubRunPolicy;
import java.util.Set;

SubRunPolicy policy = new SubRunPolicy(
        2,                                       // 最多嵌套 2 层
        4,                                       // 单父最多并发 4 个子任务
        false,                                   // 不继承二进制附件
        Set.of("query_order", "read_file"));     // 子任务只允许使用只读工具

AgentRuntime runtime = Ja.agent()
        .model(model)
        .subRunPolicy(policy)
        .enableSubtaskTool(true)
        .build();
// 如需彻底禁用子任务能力，可传 SubRunPolicy.disabled()
```
