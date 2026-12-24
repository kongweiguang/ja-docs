---
title: HITL 审批与交互提问
description: 使用统一的 SuspensionBatch 承载工具人工审批、内置 ask_user 结构化表单提问与子任务等待，提供有界终态感知恢复示例。
---

<!-- @author kongweiguang -->

Ja 0.3.4 用一套统一的 **`SuspensionBatch`（挂起批）** 机制承接全部三种挂起场景：**工具审批（`APPROVAL`）**、**结构化交互提问（`USER_INPUT`）** 与 **子任务等待（`CHILD_WAIT`）**。挂起期间零副作用、释放租约、不占线程，支持跨 HTTP 请求、跨页面刷新乃至跨节点无缝恢复同一 `AgentRun<T>`。

## 1. 统一挂起状态机

```mermaid
flowchart TD
    P["PREPARE_TOOLS 命中审批 / ask_user / wait_subtasks"]
    S["RunState.SUSPENDED (原子落盘 ToolIntent + OPEN SuspensionBatch · 释放租约)"]
    SUB["外部调用 session.submitSuspension(runId, batchId, SuspensionSubmission)"]
    CHK{"批内全部已决?<br/>(allResolved == true)"}
    KEEP["保持 OPEN，返回新 revision"]
    READY["转为 READY，自动唤醒同一 AgentRun 续跑"]
    P --> S --> SUB --> CHK
    CHK -- 否 --> KEEP --> SUB
    CHK -- 是 --> READY
```

| `SuspensionKind` | 触发来源 | 请求载荷 | 回答载荷 | 外部可提交 |
| --- | --- | --- | --- | --- |
| `APPROVAL` | `@JaTool(requiresApproval=true)`、`ApprovalPolicy.requiredTools`、`GuardrailDecision.AskApproval` | `ApprovalRequest(toolCallId, toolName, argumentSummary, reason)` | `ApprovalAnswer(boolean approved, String reason)` | 是 |
| `USER_INPUT` | 内置 `ask_user` 工具、`GuardrailDecision.AskInput` | `InputRequest(title, description, JsonObject schema)` | `InputSubmission(JsonObject values)` | 是 |
| `CHILD_WAIT` | 内置 `wait_subtasks` 工具 | `ChildWaitRequest(childRuns, requireAll, waitUntil)` | `ChildWaitResult(outcomes, timedOut)` | 否（运行时内部） |

## 2. 两条安全不变量

:::caution[审批安全底线]
1. **强制审批不可被绕过**：标记 `requiresApproval = true`（或在 `ApprovalPolicy.requiredTools` 中）的工具，即便前置守卫返回了 `AskInput`，引擎也绝不会绕过强制审批。
2. **指纹防漂移保护**：`PREPARE_TOOLS` 会冻结工具定义、参数、`policyRevision` 与 `AgentTool.environmentFingerprint()`。等待期间若环境或策略变更，恢复执行时自动拒绝。
:::

## 3. 有界、终态感知的审批挂起与恢复

挂起期间 `run.result()` 不会完成！务必使用**有界超时 + 终态感知**循环（或监听 `AgentEvent.SuspensionOpened` / 由独立 HTTP 审批接口调用 `submitSuspension`），并校验 `item.request() instanceof ApprovalRequest`：

```java
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.suspension.ApprovalAnswer;
import io.github.kongweiguang.ja.agent.suspension.ApprovalRequest;
import io.github.kongweiguang.ja.agent.suspension.ItemState;
import io.github.kongweiguang.ja.agent.suspension.SuspensionBatch;
import io.github.kongweiguang.ja.agent.suspension.SuspensionItem;
import io.github.kongweiguang.ja.agent.suspension.SuspensionState;
import io.github.kongweiguang.ja.agent.suspension.SuspensionSubmission;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

AgentRun<String> run = session.prompt("给订单 ORD-1024 退款 128 元");
CompletableFuture<AgentResult<String>> resultFuture = run.result().toCompletableFuture();
Instant deadline = Instant.now().plus(Duration.ofMinutes(2));

while (!resultFuture.isDone() && !run.state().isTerminal()) {
    if (!Instant.now().isBefore(deadline)) {
        run.abort("Timed out waiting for approval");
        throw new TimeoutException("Run did not finish before deadline: " + run.runId());
    }
    boolean handled = false;
    Optional<SuspensionBatch> open = session.openSuspension(run.runId());
    if (open.isPresent() && open.get().state() == SuspensionState.OPEN) {
        SuspensionBatch batch = open.get();
        long revision = batch.revision();
        for (SuspensionItem item : batch.items()) {
            if (item.state() == ItemState.PENDING && item.request() instanceof ApprovalRequest approval) {
                var submitted = session.submitSuspension(
                        run.runId(),
                        batch.batchId(),
                        new SuspensionSubmission(
                                item.itemId(),
                                revision,
                                "approve-" + item.itemId(),
                                "operator-alice",
                                new ApprovalAnswer(true, "Approved " + approval.toolName())));
                revision = submitted.batch().revision();
                handled = true;
            }
        }
    }
    if (!handled) {
        Thread.sleep(50L);
    }
}

Duration remaining = Duration.between(Instant.now(), deadline);
long timeoutMs = Math.max(1L, remaining.toMillis());
AgentResult<String> result = resultFuture.get(timeoutMs, TimeUnit.MILLISECONDS);
if (result.isSuccess() && result.finalMessage() != null) {
    System.out.println(result.finalMessage().text());
}
```

## 4. 内置 `ask_user` 结构化交互提问

默认开启（可通过 `.enableAskUserTool(false)` 关闭）。用户提交表单后，通过 `InputSubmission(JsonObject values)` 恢复，内置 Schema 校验器自动校验字段合法性：

```java
import io.github.kongweiguang.ja.agent.suspension.InputSubmission;
import io.github.kongweiguang.ja.agent.suspension.SuspensionSubmission;
import io.github.kongweiguang.ja.ai.json.JsonObject;

JsonObject formValues = JsonObject.builder()
        .put("environment", "staging")
        .put("confirmBackup", true)
        .build();

session.submitSuspension(runId, batchId, new SuspensionSubmission(
        itemId, batch.revision(), "input-" + itemId, "user-42", new InputSubmission(formValues)));
```

## 5. 拒绝、超时与取消闭合

- **人工拒绝**：`new ApprovalAnswer(false, reason)` 不执行工具，将拒绝理由交回模型。
- **超时自动过期**：开启 `autoRecovery(true)` 后，由 `RunRecoveryScanner` 轻量级到期扫描（`DueSuspensionCursor`）将超期项标为 `ItemState.EXPIRED` 并唤醒运行收敛。
- **运行中止**：取消处于 `SUSPENDED` 的运行会自动将打开的挂起批置为 `CANCELLED` 并补齐中止态 `ToolResultMessage`。
