<!-- @author kongweiguang -->

# Durability, Crash Recovery & Unknown Outcomes

## Unified `AgentStore` (5 Ports) & `PrepareToolBatch`

`AgentStore` unifies `SessionStore`, `RunExecutionStore`, `SuspensionStore`, `RunEventJournal`, and `SessionMaintenanceStore` under one transaction boundary and strict lock order (`Session → Run → Checkpoint → Intent/Suspension → Journal`).

All tool batches—**both ordinary and suspended**—atomically commit `RunCommit.PrepareToolBatch` (all frozen `ToolIntent`s + `RunCheckpoint` + optional `SuspensionBatch`) before any side effect starts.

## Lease Fencing & Automated Crash Recovery

- **`ExecutionFence(ownerId, generation, leaseUntil)`**: Every commit checks fencing. If a worker loses its lease before entering `RUNNING`, `IntentFenceLostException` hard-blocks tool dispatch and cancels parallel siblings.
- **`RunRecoveryScanner`**: Enable `.autoRecovery(true)` with `.executingClaimLease(...)` and `.recoveryInterval(...)` to automatically reclaim expired runs and expire overdue suspension items.
- During recovery:
  - Terminal `ToolIntent`s reuse their durable results.
  - `PREPARED` intents execute after validating tool & environment fingerprints.
  - `RUNNING` intents with `ReplayPolicy.SAFE` safely replay; those with **`ReplayPolicy.NEVER`** transition to **`OUTCOME_UNKNOWN`** without blind retry.

## Reconciling `OUTCOME_UNKNOWN`

When a `ReplayPolicy.NEVER` tool crashes in-flight or a remote/Docker tool throws `ToolOutcomeUnknownException`, the run pauses in `RunState.OUTCOME_UNKNOWN` and emits `AgentEvent.ToolOutcomeUnknown`. After verifying external state, call `session.resolveUnknownOutcome(OutcomeResolutionRequest)` with one of four dispositions:
- `OutcomeDisposition.CONFIRM_SUCCEEDED` (with confirmed `ToolResult`)
- `OutcomeDisposition.CONFIRM_FAILED` (with failure `ToolResult`)
- `OutcomeDisposition.AUTHORIZE_RETRY`
- `OutcomeDisposition.TERMINATE_RUN`
