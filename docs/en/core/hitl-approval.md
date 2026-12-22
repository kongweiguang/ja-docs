<!-- @author kongweiguang -->

# Human-in-the-loop (HITL) approval

Mark risky tools with `@JaTool(requiresApproval = true)` or return `new GuardrailDecision.Ask("reason")` from a `ToolGuardrail`. Ja freezes arguments, persists the batch without side effects, suspends the run, and resumes the exact same `AgentRun` once an operator submits a decision.

```java
AgentRun run = session.prompt("Refund order ORD-1024 for 128.00");
run.result().toCompletableFuture().join();

session.pendingApprovals().ifPresent((ApprovalBatchView batch) -> {
    for (ApprovalView view : batch.approvals()) {
        ApprovalSubmission submission = new ApprovalSubmission(
                view.request().approvalId(),
                batch.expectedSessionVersion(),
                ApprovalDecision.APPROVE, // or ApprovalDecision.DENY
                "Verified by finance");
        AgentRun resumed = session.resume(submission, "operator-alice");
        System.out.println(resumed.result().toCompletableFuture().join().finalMessage().text());
    }
});
```

- `batch.approvals()` exposes redacted argument summaries only; never let clients replace frozen arguments.
- Each request carries `expiresAt`, and submissions are protected by `expectedSessionVersion` CAS + lease claims.
- Bump `ApprovalPolicy.policyRevision` whenever approval rules or parameter semantics change.

[Runtime and dual loop](/en/core/runtime-and-loop) · [JDBC store](/en/integrations/jdbc-store)
