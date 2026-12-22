<!-- @author kongweiguang -->

# Human-in-the-loop approval

Ja performs tool preflight before execution and freezes calls that require approval into a persisted approval batch. The run suspends without invoking the tool. After an authorized decision, the same run resumes from its frozen continuation.

## Approval flow

1. Validate arguments and run `ToolGuardrail` and pre-tool middleware.
2. Evaluate the approval policy.
3. Persist a safe argument summary, frozen arguments, policy revision, and continuation.
4. Release the execution slot while the run waits. No tool side effect has occurred.
5. Claim and validate the batch, session version, and policy revision when an operator submits a decision.
6. Execute approved calls and return rejection results to the model for rejected calls.

`ApprovalPolicy.defaults()` uses a 24-hour request lifetime and revision `v1`. `session.pendingApprovals()` exposes a pending batch; `session.resume(submission, operatorId)` returns the resumed `AgentRun`.

```java
var run = session.prompt("Refund order ORD-1024 for 128.00");
run.result().toCompletableFuture().join();

session.pendingApprovals().ifPresent(batch -> {
    // Render batch.requests() after authorizing the operator.
    ApprovalSubmission submission = collectDecision(batch);
    AgentRun resumed = session.resume(submission, "operator-alice");
    resumed.result().toCompletableFuture().join();
});
```

`collectDecision` is the application's authenticated review endpoint. Never accept replacement arguments from the client; the server uses the frozen batch.

## Expiry and concurrency

Requests carry expiry times. The runtime scans for expired approvals, and expired batches cannot execute. Store-level version and lease claims prevent concurrent operators or repeated submissions from executing a batch twice. Changing approval semantics should change `policyRevision` so older frozen requests are checked against the policy that created them.

[JDBC approval tables](/en/integrations/jdbc-store) · [Tool guardrails](/en/guide/spring-boot)
