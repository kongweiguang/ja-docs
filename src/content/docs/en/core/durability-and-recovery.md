---
title: Durability & Crash Recovery
description: 5-port AgentStore, 9 RunCommit types, ExecutionFence, durable CancelResult, cursor pagination, and OUTCOME_UNKNOWN reconciliation.
---

<!-- @author kongweiguang -->

Every tool batch commits durable `ToolIntent` rows atomically via **`RunCommit.PrepareToolBatch`** before any side effect begins. Losing the `ExecutionFence` throws `IntentFenceLostException` to block duplicate execution.

- **Lease renewal**: `renew(...)` returns **`RenewResult`** with `LeaseStatus` (`RENEWED` | `CANCEL_REQUESTED` | `FENCE_LOST`).
- **Durable cancellation**: `store.requestCancel(CancelRequest)` returns **`CancelResult`** (`state`, `newlyRequested`, `terminal`). Always handle `CANCEL_REQUESTED` separately from terminal `CANCELLED`.
- **Pagination cursors**: `findRecoverable(..., RecoveryCursor)`, `findDue(..., DueSuspensionCursor)`, and `purgeArchivedSessionsBefore(Instant, int) -> RetentionBatchResult`.
- **Startup reconciliation**: `AgentRuntime` invokes `reconcileOpenChildWaits()` on startup (scanning `listAllSessions(128, offset)` / `SUSPENDED` runs) even when `autoRecovery = false`.
- **Admission error `C0409`**: If `session.start(...)` throws `RUN_ADMISSION_OUTCOME_UNKNOWN`, **never switch `operationKey`**; reconcile by looking up the original key.
- **Unknown tool outcomes**: Reconcile via `session.resolveUnknownOutcome(OutcomeResolutionRequest)` (`CONFIRM_SUCCEEDED`, `CONFIRM_FAILED`, `AUTHORIZE_RETRY`, `TERMINATE_RUN`).
