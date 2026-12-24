---
title: HITL Suspension & Ask User
description: Unify tool approvals, built-in ask_user structured forms, and child-run waits under SuspensionBatch with a bounded, terminal-aware resume loop.
---

<!-- @author kongweiguang -->

Ja 0.3.3 uses one unified **`SuspensionBatch`** mechanism for all three suspension workflows: **tool approvals (`APPROVAL`)**, **interactive user forms (`USER_INPUT`)**, and **child-run waits (`CHILD_WAIT`)**. Suspended runs have zero side effects, release leases, occupy no threads, and resume seamlessly across HTTP requests, page refreshes, or cluster nodes on the exact same `AgentRun<T>`.

## 1. Unified Suspension State Machine

```mermaid
flowchart TD
    P["PREPARE_TOOLS hits approval / ask_user / wait_subtasks"]
    S["RunState.SUSPENDED (atomically persists ToolIntent + OPEN SuspensionBatch · releases lease)"]
    SUB["Caller invokes session.submitSuspension(runId, batchId, SuspensionSubmission)"]
    CHK{"All items resolved?<br/>(allResolved == true)"}
    KEEP["Stay OPEN, return incremented revision"]
    READY["Transition to READY, wake exact same AgentRun"]
    P --> S --> SUB --> CHK
    CHK -- No --> KEEP --> SUB
    CHK -- Yes --> READY
```

| `SuspensionKind` | Trigger | Request Payload | Answer Payload | Externally Submittable |
| --- | --- | --- | --- | --- |
| `APPROVAL` | `@JaTool(requiresApproval=true)`, `ApprovalPolicy.requiredTools`, `GuardrailDecision.AskApproval` | `ApprovalRequest(toolCallId, toolName, argumentSummary, reason)` | `ApprovalAnswer(boolean approved, String reason)` | Yes |
| `USER_INPUT` | Built-in `ask_user` tool, `GuardrailDecision.AskInput` | `InputRequest(title, description, JsonObject schema)` | `InputSubmission(JsonObject values)` | Yes |
| `CHILD_WAIT` | Built-in `wait_subtasks` tool | `ChildWaitRequest(childRuns, requireAll, waitUntil)` | `ChildWaitResult(outcomes, timedOut)` | No (internal) |

## 2. Two Safety Invariants

:::caution[Approval Safety Baseline]
1. **Mandatory approval cannot be bypassed**: tools marked `requiresApproval = true` (or listed in `ApprovalPolicy.requiredTools`) can never be bypassed even if a guardrail returns `AskInput`.
2. **Fingerprint drift protection**: `PREPARE_TOOLS` freezes the tool definition, arguments, `policyRevision`, and `AgentTool.environmentFingerprint()`. If environment or policy changes while waiting, execution is rejected on resume.
:::

## 3. Bounded, Terminal-Aware Approval Suspend & Resume Loop

`run.result()` stays open while suspended! Always poll inside a **bounded timeout + terminal-aware** loop (or listen for `AgentEvent.SuspensionOpened` / submit from a separate HTTP approval endpoint), checking `item.request() instanceof ApprovalRequest`:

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

AgentRun<String> run = session.prompt("Refund order ORD-1024 for 128.00");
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

## 4. Built-in `ask_user` Structured Input Tool

Enabled by default (disable via `.enableAskUserTool(false)`). When the user submits the form, resume with `InputSubmission(JsonObject values)`—validated automatically against the request JSON Schema:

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

## 5. Denial, Expiry & Cancellation Closure

- **Human denial**: `new ApprovalAnswer(false, reason)` skips execution and returns the denial reason to the model.
- **Automatic expiry**: with `autoRecovery(true)`, `RunRecoveryScanner` uses lightweight `DueSuspensionCursor` scans to mark overdue items `ItemState.EXPIRED` and wake the run to converge.
- **Run abort**: cancelling a `SUSPENDED` run marks the open batch `CANCELLED` and synthesizes aborted `ToolResultMessage` entries.
