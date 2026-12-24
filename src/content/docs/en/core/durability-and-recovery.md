---
title: Durability & Recovery
description: Deep dive into the 5-port AgentStore, 9 RunCommit commands, ExecutionFence lease renewal, durable CancelResult, paginated recovery cursors, and OUTCOME_UNKNOWN reconciliation.
---

<!-- @author kongweiguang -->

Ja 0.3.4 guarantees no lost progress and no duplicate side effects across restarts or network blips through the **unified 5-port `AgentStore`**, **preflight persistence (`PrepareToolBatch`)**, **lease fencing (`ExecutionFence`)**, **durable cancellation (`CancelResult`)**, **automated crash recovery (`RunRecoveryScanner`)**, and **`OUTCOME_UNKNOWN` operator reconciliation**.

## 1. Unified 5-Port `AgentStore`

Every adapter locks strictly in order **`Session → Run → Checkpoint → Intent/Suspension → Journal`** within one transaction to eliminate deadlocks:

| Port | Core Responsibility | Key Methods |
| --- | --- | --- |
| `SessionStore` | Session tree, branches, attachments, seeded child sessions | `create`, `readActive`, `readTree`, `branch`, `findAttachment`, `createSeededSession` |
| `RunExecutionStore` | Run lifecycle, claims, durable cancel, cursor recovery, atomic commits | `start`, `claim`, `renew -> RenewResult`, `requestCancel -> CancelResult`, `findRunStatuses`, `findRecoverable(..., RecoveryCursor)`, `commit(RunCommit)`, `admitChildRun` |
| `SuspensionStore` | Unified suspension lookup, submission, cancellation, due scans | `findOpen`, `findBatch`, `submit`, `cancelOpen`, `findDue(..., DueSuspensionCursor)` |
| `RunEventJournal` | Persisted milestone journal and cursor pagination | `readAfter`, `highWatermark`, `snapshot` |
| `SessionMaintenanceStore` | Multi-tenant listing, archiving, and batched retention | `listSessions`, `listAllSessions`, `archive`, `purge`, `purgeArchivedSessionsBefore(Instant, int) -> RetentionBatchResult` |

## 2. 9 `RunCommit` Commands & Unified Durable Tool Batches

1. `AdvancePhase`: advances phase and checkpoint.
2. `CommitModelResponse`: atomically commits model output, usage ledger, and milestones (`CommitResult.appendedEvents`).
3. **`PrepareToolBatch`**: atomically persists all frozen `ToolIntent` rows (args, fingerprint, `ReplayPolicy`, `executionKey`), `RunCheckpoint`, and optional `SuspensionBatch` before any side effect runs.
4. `RecordToolIntentRunning`: moves intent to `RUNNING` under lease fence verification.
5. `CommitToolIntentResult`: persists an individual tool completion or error.
6. `CommitToolBatch`: commits `ToolResultMessage` entries in original assistant order once the batch closes.
7. `ResolveUnknownOutcome`: records manual/system reconciliation against an unknown ledger item.
8. `CommitCompaction`: atomically appends a `COMPACTION` entry.
9. `FinishRun`: commits terminal outcome and releases `activeRunId` slot and lease.

## 3. Lease Fencing (`ExecutionFence`) & Durable Cancel (`CancelResult`)

Both lease renewal and cancellation intents are durable state:

- **`renew(...)` returns `RenewResult`** carrying `LeaseStatus`: **`RENEWED` | `CANCEL_REQUESTED` | `FENCE_LOST`**. During `CANCEL_REQUESTED`, leases continue renewing so confirmed non-`SAFE` tool results can commit safely before closing.
- **`store.requestCancel(CancelRequest)` returns `CancelResult`** carrying `state`, `newlyRequested`, and `terminal`. **Never assume returning means terminal `CANCELLED`**—handle `CANCEL_REQUESTED` separately!

### Versioned Profile Recovery & Hot-Update Idempotency (Ja 0.3.4)

- **Pinned definition vs. active authorization**: `RecoveryValidator` verifies the pinned historical definition via `resolveForRecovery(sessionKey, profileId, version, fingerprint)` and separately checks active authorization/ceilings via `resolve(sessionKey, profileId)`. Prompt-only upgrades to v2 do not break suspended v1 runs, while deleting a profile or revoking a model/tool/MCP server fails closed.
- **Retryable resolver outages**: transient retryable `JaException` failures from `RunProfileResolver` produce non-terminal `PROFILE_RESOLVER_UNAVAILABLE` rejections so the recovery scanner retries automatically.
- **Hot-update idempotency & zero-DDL compatibility**: new admissions compute caller-intent fingerprints (`RunFingerprints.callerRequest(...)` / `callerChild(...)`) so retrying the same `operationKey` after a v1 → v2 hot-update returns the original run; `StoreRecordCodec` keeps reading legacy v2 JSON snapshots and validating against v2 fingerprints with zero JDBC DDL changes.

```java
import io.github.kongweiguang.ja.agent.store.CancelRequest;
import io.github.kongweiguang.ja.agent.store.CancelResult;

CancelResult cancel = store.requestCancel(
        new CancelRequest(runKey, "cancel-op-1", "operator-alice", "user requested cancel"));
if (!cancel.terminal()) {
    // Still CANCEL_REQUESTED; wait for the active segment to complete protocol closure
}
```

## 4. Automated Crash Recovery (`RunRecoveryScanner`) & Stable Cursors

With `autoRecovery(true)`, `RunRecoveryScanner` paginates recoverable runs via **`RecoveryCursor`**, refreshes `clock.instant()` before every `claim`, and decouples lightweight due-suspension scans (**`DueSuspensionCursor`**) from heavy recovery scans.

> **Startup scan note**: even when `autoRecovery` is `false`, `AgentRuntime` calls `reconcileOpenChildWaits()` at startup (scanning `store.listAllSessions(128, offset)`) to inspect stranded `SUSPENDED` child waits.

### Recovery Decision Rules for Tool Intents

| Prior `ToolIntentState` | `ReplayPolicy` | Recovery Action |
| --- | --- | --- |
| `SUCCEEDED` / `FAILED` / `REJECTED` / `CANCELLED` | Any | Reuse persisted result; never re-run |
| `PREPARED` | Any | Execute after verifying fingerprint has not drifted |
| `RUNNING` | `SAFE` (within replay budget, unchanged fingerprint) | Replay safely (`attempt + 1`) |
| `RUNNING` | **`NEVER`** | **Never auto-retry!** Move to `OUTCOME_UNKNOWN` and pause run |

## 5. `OUTCOME_UNKNOWN` Reconciliation Loop

```mermaid
flowchart LR
    U["ToolIntent enters OUTCOME_UNKNOWN<br/>(emit ToolOutcomeUnknown · release lease)"]
    C["Operator / reconciler verifies downstream truth"]
    R["session.resolveUnknownOutcome(OutcomeResolutionRequest)"]
    D1["CONFIRM_SUCCEEDED / CONFIRM_FAILED<br/>record verified result & continue Run"]
    D2["AUTHORIZE_RETRY<br/>explicitly authorize one retry"]
    D3["TERMINATE_RUN<br/>terminate Run (FAILED)"]
    U --> C --> R
    R --> D1
    R --> D2
    R --> D3
```

While any intent in a parallel batch remains `OUTCOME_UNKNOWN`, the batch stays `OUTCOME_UNKNOWN`. When cancellation coincides with `OUTCOME_UNKNOWN`, the runtime never silently replays side effects.

```java
import io.github.kongweiguang.ja.agent.execution.intent.OutcomeDisposition;
import io.github.kongweiguang.ja.agent.execution.intent.OutcomeResolutionRequest;
import io.github.kongweiguang.ja.agent.run.RunKey;
import io.github.kongweiguang.ja.agent.tool.ToolResult;

OutcomeResolutionRequest resolution = new OutcomeResolutionRequest(
        new RunKey(session.key(), runId),
        batchId,
        callIndex,
        expectedRunRevision,
        OutcomeDisposition.CONFIRM_SUCCEEDED,
        "ops-zhangsan",
        "Verified payment ledger TX-20261222-889 confirms refund succeeded",
        "resolve-op-" + batchId + "-" + callIndex,
        ToolResult.text("{\"status\":\"REFUNDED\",\"txId\":\"TX-20261222-889\"}"));
session.resolveUnknownOutcome(resolution);
```
