---
title: HITL Suspension & Ask User
description: Unified SuspensionBatch for tool approvals, ask_user forms, and child-run waits with bounded terminal-aware resume loops.
---

<!-- @author kongweiguang -->

One **`SuspensionBatch`** model handles `APPROVAL`, `USER_INPUT` (`ask_user`), and `CHILD_WAIT` (`wait_subtasks`). Suspended runs release execution leases with zero side effects.

```java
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
                        run.runId(), batch.batchId(),
                        new SuspensionSubmission(item.itemId(), revision, "approve-" + item.itemId(),
                                "operator-alice", new ApprovalAnswer(true, "Approved " + approval.toolName())));
                revision = submitted.batch().revision();
                handled = true;
            }
        }
    }
    if (!handled) Thread.sleep(50L);
}
```

Mandatory `requiresApproval = true` tools cannot be bypassed by `AskInput`, and `environmentFingerprint()` prevents approval drift across restarts.
