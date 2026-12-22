<!-- @author kongweiguang -->

# 人机协同（HITL）：审批挂起与交互提问

在企业生产场景里，Agent 不能“闷头把所有操作都干完”——发起资金退款、删改生产数据前必须等待人工确认；信息不全时也需要主动弹出表单向用户澄清。

Ja 1.0 用一套统一的 **`SuspensionBatch`（挂起批）** 机制承接全部三种挂起场景：**工具审批（`APPROVAL`）**、**结构化交互提问（`USER_INPUT`）** 与 **子任务等待（`CHILD_WAIT`）**。挂起期间零副作用、释放租约、不占线程，支持跨 HTTP 请求、跨页面刷新乃至跨节点无缝恢复同一 `AgentRun<T>`。

## 1. 统一挂起模型与状态流转

```text
PREPARE_TOOLS 阶段命中审批 / ask_user / wait_subtasks
        │
        ▼ 原子提交 RunCommit.PrepareToolBatch（冻结 ToolIntent + 创建 OPEN 状态 SuspensionBatch）
  RunState.SUSPENDED（零工具副作用，释放 ExecutionFence 租约）
  发出 AgentEvent.SuspensionOpened + AgentEvent.RunSuspended
        │
        │  ← 此时客户端可断开连接、用户可几分钟甚至几小时后再来操作 →
        ▼ 外部调用 session.submitSuspension(runId, batchId, SuspensionSubmission)
          （带 expectedRevision 乐观锁 + operationKey 幂等键 + actor 审计人）
        │
   ┌────┴───────────────────────────────┐
   │ 批内仍有 PENDING 项                 │ 批内所有项均已决（allResolved == true）
   ▼                                    ▼
  保持 OPEN，返回更新后的 revision     批次转为 READY，自动唤醒同一 AgentRun 续跑！
                                      ├─ 批准项 → 校验指纹未漂移后执行工具
                                      ├─ 拒绝/超时项 → 生成拒绝 ToolResult 交回模型
                                      └─ 提问项 → 校验表单值后回传给模型继续推理
```

### 挂起类型与配对载荷

| `SuspensionKind` | 触发来源 | 请求载荷（`SuspensionRequest`） | 回答载荷（`SuspensionAnswer`） | 外部可提交？ |
| --- | --- | --- | --- | --- |
| `APPROVAL` | `@JaTool(requiresApproval=true)`、`ApprovalPolicy.requiredTools`、`GuardrailDecision.AskApproval` | `ApprovalRequest(toolCallId, toolName, argumentSummary, reason)` | `ApprovalAnswer(boolean approved, String reason)` | 是 |
| `USER_INPUT` | 内置 `ask_user` 工具、`GuardrailDecision.AskInput` | `InputRequest(title, description, JsonObject schema)` | `InputSubmission(JsonObject values)` | 是 |
| `CHILD_WAIT` | 内置 `wait_subtasks` 工具 | `ChildWaitRequest(childRuns, requireAll, waitUntil)` | `ChildWaitResult(outcomes, timedOut)` | 否（由运行时内部完成） |

## 2. 触发工具人工审批的三种方式

1. **工具声明级（强约束）**：在方法上标注 `@JaTool(..., requiresApproval = true)` 或 `ToolFlags.builder().requiresApproval(true)`。
2. **运行时策略级（集中管控）**：通过 `ApprovalPolicy` 按工具名强制纳管，并可配置超时、脱敏投影器和策略版本：
   ```java
   import io.github.kongweiguang.ja.agent.suspension.ApprovalPolicy;
   import io.github.kongweiguang.ja.agent.suspension.DefaultApprovalArgumentProjector;
   import java.time.Duration;
   import java.util.Map;
   import java.util.Set;

   ApprovalPolicy approvalPolicy = new ApprovalPolicy(
           Duration.ofHours(24),                           // 默认审批超时
           DefaultApprovalArgumentProjector.strictDefault(),// 自动脱敏敏感字段并裁剪大参数
           "finance-v2",                                   // 策略版本（纳入指纹）
           Map.of("refund_order", Duration.ofHours(2)),    // 按工具覆盖超时
           Set.of("refund_order", "delete_customer"));     // 强制审批工具集合
   ```
3. **动态条件级（守卫判断）**：在 `ToolGuardrail` 或 `AgentMiddleware.beforeToolCall` 中按金额、租户或参数条件返回 `new GuardrailDecision.AskApproval(reason, argumentSummary)`。

::: warning 两条重要安全不变量
1. **强制审批不可被绕过**：如果某个工具被声明为 `requiresApproval = true`（或在 `ApprovalPolicy.requiredTools` 中），即便前置守卫返回了 `AskInput`，引擎也绝不会绕过强制审批。
2. **指纹防漂移保护**：`PREPARE_TOOLS` 会冻结工具定义、参数、`policyRevision` 以及 `AgentTool.environmentFingerprint()`（例如工作区路径或 Docker 镜像/禁网策略）。如果审批等待期间工具策略或运行环境发生变更，恢复执行时会自动检测漂移并拒绝，防止“批 A 跑 B”。
:::

## 3. 完整代码：审批挂起与非阻塞恢复

### 模式 A：同一进程内非阻塞监听恢复

::: warning 切勿在未提交审批前阻塞 `run.result().join()`
挂起期间 `run.result()` 不会完成！必须先监听 `AgentEvent.SuspensionOpened`（或从独立 HTTP 接口查询 `session.openSuspension(runId)`）提交决策，然后再等待 `run.result()`。
:::

```java
import io.github.kongweiguang.ja.agent.event.AgentEvent;
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.store.command.SuspensionSubmitResult;
import io.github.kongweiguang.ja.agent.suspension.ApprovalAnswer;
import io.github.kongweiguang.ja.agent.suspension.ItemState;
import io.github.kongweiguang.ja.agent.suspension.SuspensionBatch;
import io.github.kongweiguang.ja.agent.suspension.SuspensionItem;
import io.github.kongweiguang.ja.agent.suspension.SuspensionSubmission;
import java.util.concurrent.CompletableFuture;

AgentRun<String> run = session.prompt("请把订单 ORD-1024 退款 128 元，原因：破损。");
CompletableFuture<SuspensionBatch> suspended = new CompletableFuture<>();

try (AutoCloseable sub = run.events().onEvent(sequenced -> {
    if (sequenced.event() instanceof AgentEvent.SuspensionOpened opened) {
        suspended.complete(opened.batch());
    }
})) {
    SuspensionBatch batch = suspended.join();
    long revision = batch.revision(); // 每次提交成功后用最新 revision 推进 CAS

    for (SuspensionItem item : batch.items()) {
        if (item.state() == ItemState.PENDING) {
            SuspensionSubmitResult submitted = session.submitSuspension(
                    run.runId(),
                    batch.batchId(),
                    new SuspensionSubmission(
                            item.itemId(),
                            revision,
                            "approve-" + item.itemId(),     // 幂等键：重试直接返回 idempotentReplay=true
                            "finance-alice",                // 审计操作人
                            new ApprovalAnswer(true, "已核对破损凭证，准予退款")));
            revision = submitted.batch().revision();
        }
    }

    AgentResult<String> result = run.result().toCompletableFuture().join();
    System.out.println("最终回复: " + result.finalMessage().text());
}
```

### 模式 B：生产 Web 服务跨请求 / 跨节点恢复

在真实微服务中，“发起对话”和“人工点击审批”通常是两个完全独立的 HTTP 请求（甚至落在不同 Pod 上，只要共享同一个 `JdbcAgentStore`）：

```java
// 1. 审批页面查询待处理挂起批
Optional<SuspensionBatch> maybeBatch = session.openSuspension(runId);

// 2. 审核员在页面点击「批准」或「驳回」后，后端执行提交
SuspensionSubmitResult res = session.submitSuspension(
        runId,
        batchId,
        new SuspensionSubmission(
                itemId,
                expectedRevision,
                clientOperationKey,
                authenticatedOperatorId,
                new ApprovalAnswer(approved, comment)));

// 若 res.becameReady() == true，框架已在后台自动唤醒该 Run 继续执行；
// 前端只需用 RunKey + Last-Event-ID 重新连接 SSE 端点即可看到后续输出！
```

## 4. 内置 `ask_user` 结构化交互提问

除了被动拦截高危工具，Ja 还内置了 **`AskUserTool`（工具名 `ask_user`）**，默认开启（可通过 `.enableAskUserTool(false)` 关闭）。当模型判断用户需求缺少关键参数（如预算区间、部署环境、目标日期）时，可主动调用 `ask_user` 提出带 JSON Schema 的表单问题：

- **内置防滥用约束**：`title`（1..256 字符）、`description`（最多 4096 字符）、`schema` 对象最大嵌套深度 `4`、最多 `32` 个字段、最大 `16 KiB`、枚举最多 `128` 项、仅允许基础 JSON 类型（`string` / `number` / `integer` / `boolean` / `array`）与本地 `#/...` 引用。
- **表单提交自动校验**：前端按 `InputRequest.schema()` 渲染动态表单，用户填写后后端用 `InputSubmission` 提交，`AskUserTool.validateInputValues(...)` 会自动按 Schema 校验输入合法性：

```java
import io.github.kongweiguang.ja.agent.suspension.InputSubmission;
import io.github.kongweiguang.ja.agent.suspension.SuspensionSubmission;
import io.github.kongweiguang.ja.ai.json.JsonObject;

JsonObject formValues = JsonObject.builder()
        .put("environment", "staging")
        .put("confirmBackup", true)
        .build();

session.submitSuspension(
        runId,
        batchId,
        new SuspensionSubmission(
                itemId,
                batch.revision(),
                "input-" + itemId,
                "user-42",
                new InputSubmission(formValues)));
```

## 5. 超时过期、拒绝与取消闭合

- **人工拒绝**：提交 `new ApprovalAnswer(false, "金额超标")` 后，该工具不会执行，而是生成包含拒绝理由的 `ToolResult` 交回模型，由模型向用户解释或调整方案。
- **超时自动过期**：开启 `autoRecovery(true)` 后，`RunRecoveryScanner` 会定期扫描到达 `expiresAt` 的未决项，将其自动标为 `ItemState.EXPIRED`（操作人 `system:expiry`）并唤醒运行完成收口。
- **运行中止**：对处于 `SUSPENDED` 状态的运行调用 `run.abort(...)`，引擎会自动将打开的挂起批置为 `CANCELLED`，并为所有未执行工具补齐中止态 `ToolResultMessage`，确保会话历史完整闭合。
