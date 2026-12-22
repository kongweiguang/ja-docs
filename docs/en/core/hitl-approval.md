<!-- @author kongweiguang -->

# Human-in-the-Loop (HITL) Suspension & `ask_user`

Ja `1.0.0` unifies tool approval (`APPROVAL`), structured user input (`USER_INPUT`), and child-run waits (`CHILD_WAIT`) under a single durable **`SuspensionBatch`** model. Suspended runs produce zero tool side effects, release their lease, and resume seamlessly across HTTP requests or cluster nodes.

## Approval & Resume Flow

```java
import io.github.kongweiguang.ja.agent.event.AgentEvent;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.suspension.*;
import java.util.concurrent.CompletableFuture;

AgentRun<String> run = session.prompt("Refund order ORD-1024 for $128.");
CompletableFuture<SuspensionBatch> suspended = new CompletableFuture<>();

try (AutoCloseable sub = run.events().onEvent(sequenced -> {
    if (sequenced.event() instanceof AgentEvent.SuspensionOpened opened) {
        suspended.complete(opened.batch());
    }
})) {
    SuspensionBatch batch = suspended.join();
    long revision = batch.revision();
    for (SuspensionItem item : batch.items()) {
        if (item.state() == ItemState.PENDING) {
            var res = session.submitSuspension(
                    run.runId(),
                    batch.batchId(),
                    new SuspensionSubmission(
                            item.itemId(),
                            revision,
                            "approve-" + item.itemId(),
                            "operator-alice",
                            new ApprovalAnswer(true, "Approved by finance")));
            revision = res.batch().revision();
        }
    }
    var result = run.result().toCompletableFuture().join();
}
```

## Built-in `ask_user` Tool

Enabled by default (`enableAskUserTool(true)`), `ask_user` lets the model request structured JSON Schema form input (bounded to max depth `4`, `32` fields, `16 KiB`). Submit answers via `new InputSubmission(JsonObject values)`. Tools marked `requiresApproval = true` can never be bypassed by `AskInput`, and `AgentTool.environmentFingerprint()` detects workspace/policy drift before resuming.
