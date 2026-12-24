---
title: Runtime, Dual Loop & Events
description: Understand Ja 0.3.4's 6-phase RunEngine, dual-queue model, two-phase graceful drain(), CostPolicy, PendingQueuePolicy, and all 27 event types.
---

<!-- @author kongweiguang -->

This page follows a user request end to end across the four pillars of Ja's core runtime: **object lifecycle & graceful drain**, **Pi dual loop & 6-phase `RunEngine`**, **profiles & runtime governance**, and **27 typed events with authoritative delivery (`REPLAY | LIVE`)**.

## 1. Core Objects & Responsibility Boundaries

```mermaid
flowchart TB
    RT["AgentRuntime (app singleton · frozen config)"]
    SS["AgentSession (isolated by SessionKey · serial per session)"]
    RUN["AgentRun&lt;T&gt; (single execution handle)"]
    ED["EventDelivery (persisted milestone replay + live stream)"]
    REC["RunRecoveryScanner (crash takeover + expiry scan)"]
    RT --> SS
    SS --> RUN
    RT --> ED
    RT --> REC
```

### Picking the Right Entry Method

| Goal | Recommended API | Return Type |
| --- | --- | --- |
| One-shot script QA (no multi-turn session) | `Ja.quickChat(model, prompt)` | `String` |
| Standard multi-turn conversation | `session.prompt(text)` / `session.prompt(userMessage)` | `AgentRun<String>` |
| Production endpoint (idempotency key, Profile, overrides) | `session.start(RunRequest.<T>builder()...build())` | `AgentRun<T>` |
| Start with profile defaults | `session.startWithProfileDefaults(ProfileRunRequest.of(profileId, userMessage))` | `AgentRun<?>` |
| Typed structured extraction (decoded to Java Record) | `session.promptStructured(userMessage, contract)` | `AgentRun<T>` |
| Query history or attach to an existing run | `session.findRun(runId)` / `session.listRuns()` | `Optional<AgentRun<?>>` / `List<StoredRun>` |

### `RuntimeState` & Two-Phase Graceful `drain()`

Ja 0.3.4 models the runtime lifecycle explicitly via **`RuntimeState`**: `RUNNING` → `DRAINING` → `CLOSING` → `CLOSED`. During Kubernetes rolling deploys, call `runtime.drain(Duration)` first to stop accepting new runs and wait for active segments to converge, then call `close()`:

```java
import io.github.kongweiguang.ja.agent.run.DrainResult;
import java.time.Duration;

// RUNNING -> DRAINING -> CLOSING -> CLOSED
DrainResult drained = runtime.drain(Duration.ofSeconds(15));
runtime.close();
```

## 2. Pi Dual Loop & 6-Phase `RunEngine`

Every new request, HITL approval resume, child wake-up, and crash recovery converges into one deterministic state machine: **`RunEngine.advance(...)`**.

```mermaid
flowchart TD
    P1["1. PREPARE_TURN<br/>Assemble context · prompt sections · compaction"]
    P2["2. CALL_MODEL<br/>Stream model · retry / failover / overflow compaction"]
    D1{"Has tool calls<br/>and not truncated?"}
    P3["3. PREPARE_TOOLS<br/>Schema validation · Guardrail · beforeToolCall<br/>Atomic PrepareToolBatch commit"]
    D2{"Needs suspension?<br/>(approval/input/child)"}
    SUSP["SUSPENDED<br/>Zero side effects · release lease"]
    P4["4. EXECUTE_TOOLS<br/>Fence check · parallel/serial execution<br/>Original-order ToolResult + drain SteeringQueue"]
    P5["5. FINALIZE_TURN<br/>Structured check / Steering / FollowUp check"]
    D3{"All done?"}
    P6["6. FINALIZE_RUN<br/>Commit terminal state · release lease · close stream"]

    P1 --> P2 --> D1
    D1 -- Yes --> P3 --> D2
    D2 -- Yes --> SUSP
    D2 -- No --> P4 --> P1
    D1 -- No --> P5 --> D3
    D3 -- "No (correction or queue non-empty)" --> P1
    D3 -- Yes --> P6
```

### Dual Queues: `SteeringQueue` vs `FollowUpQueue`

Ja separates mid-run redirection from queued follow-up tasks (`QueueDrainMode` lives in **`io.github.kongweiguang.ja.agent.run.QueueDrainMode`**), bounded by **`PendingQueuePolicy`** (default **`64` items / `2 MiB`**):

| Queue | API | When Drained | Typical Use |
| --- | --- | --- | --- |
| **Steering** | `session.steer(UserMessage)` | Immediately after the current tool batch, before the next `CALL_MODEL` | "Only look at East China orders" |
| **Follow-up** | `session.followUp(UserMessage)` | After the inner tool loop ends naturally, before closing `AgentRun` | "Then generate a weekly summary" |

Both queues support `QueueDrainMode.ONE_AT_A_TIME` (default) and `QueueDrainMode.ALL`.

### Truncation Guard & Abort Protocol Closure

- **Never execute truncated calls**: if the model returns `StopReason.LENGTH`, or Google Gemini ends early without a terminal `finishReason` (`C0200`), `RunEngine` **never executes** incomplete tool calls and feeds a structured error back to the model.
- **Abort protocol closure**: calling `run.abort("user cancelled")` or `store.requestCancel(...)` cancels open suspension batches and synthesizes aborted `ToolResultMessage` entries for unexecuted tools; dispatched calls with unconfirmed side effects transition to `OUTCOME_UNKNOWN`.

## 3. `RunState` Transitions & Idempotent `RunRequest`

| State | Category | Meaning |
| --- | --- | --- |
| `ACCEPTED` | Active | Durably admitted with initial entries, waiting for worker claim |
| `RUNNING` | Active | Owned by a node holding an `ExecutionFence` lease |
| `SUSPENDED` | Blocked | Parked on approval, `ask_user`, or `wait_subtasks`; lease released |
| `OUTCOME_UNKNOWN` | Blocked | Contains an ambiguous side-effecting tool call pending reconciliation |
| `CANCEL_REQUESTED` | Active | Durable cancellation intent accepted (lease keeps renewing) for protocol closure |
| `COMPLETED` | Terminal | Finished cleanly (text or typed `result.value()` ready) |
| `CANCELLED` | Terminal | Cancelled with full protocol closure |
| `FAILED` | Terminal | Failed due to unrecoverable error, budget limit, loop guard, or reconciliation |

:::caution[Handling `C0409` (`RUN_ADMISSION_OUTCOME_UNKNOWN`)]
On HTTP write endpoints, always supply a stable `operationKey`. If `session.start(...)` throws `C0409` (`RUN_ADMISSION_OUTCOME_UNKNOWN`), admission persistence may have succeeded—**never retry with a new `operationKey`**, query the original `operationKey` to reconcile.
:::

## 4. `RunProfile`, Governance & `CostPolicy`

```java
import io.github.kongweiguang.ja.agent.governance.CostPolicy;
import io.github.kongweiguang.ja.agent.governance.LoopGuardPolicy;
import io.github.kongweiguang.ja.agent.governance.PendingQueuePolicy;
import io.github.kongweiguang.ja.agent.governance.RunBudget;
import io.github.kongweiguang.ja.agent.profile.RunProfile;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import io.github.kongweiguang.ja.ai.model.ThinkingLevel;
import java.time.Duration;
import java.util.Set;

RunProfile auditorProfile = RunProfile.builder("finance-auditor", ModelRef.openAi("gpt-4.1"))
        .addCandidateModel(ModelRef.anthropic("claude-sonnet-4-5"))
        .systemPrompt("You are a financial auditor. Call read-only query tools only.")
        .allowedTools(Set.of("query_order", "query_ledger"))
        .defaultBudget(RunBudget.builder()
                .maxModelCalls(10)
                .maxToolCalls(20)
                .maxTotalTokens(80_000L)
                .maxActiveDuration(Duration.ofMinutes(3))
                .costPolicy(CostPolicy.REQUIRE_PRICING) // also auto-promoted when maxCost is set
                .build())
        .loopGuardPolicy(LoopGuardPolicy.defaults())
        .thinkingLevel(ThinkingLevel.MEDIUM)
        .build();

PendingQueuePolicy queuePolicy = PendingQueuePolicy.defaults(); // 64 items, 2 MiB
```

| Guard | Core Type | Default Behavior |
| --- | --- | --- |
| **Budget & Cost Policy** | `RunBudget` + `CostPolicy` | Caps model/tool calls, tokens, active duration, `deadline`, and `maxCost`; setting `maxCost` promotes `effectiveCostPolicy()` to `REQUIRE_PRICING` and fails fast when pricing is missing |
| **Loop Guard** | `LoopGuardPolicy` | Window `8`; warns at `3` repeats or `3` consecutive failures via `WarnAndSelfCorrect`, then `Terminate` (exempts `ask_user` / `wait_subtasks`) |
| **Concurrency Admission** | `ExecutionAdmissionPolicy` | `64` global runs, `16` per tenant, `4` concurrent tools per run, `32` global tools, `10s` acquire timeout (`tryAcquireRun(String)` with ref-counted cleanup) |
| **Pending Queue Limit** | `PendingQueuePolicy` | Default `64` items / `2 MiB` |

### Dynamic Versioned `RunProfile`, `AccessScope` & `ProfileCeiling`

Ja 0.3.4 decouples shared application-level infrastructure (`AgentRuntime`) from dynamic, immutable agent definitions (`RunProfile`), including a pure-dynamic mode (supply `profileResolver(...)` without requiring a static default model or profile):

- **`RunProfileResolver` & `InMemoryRunProfileRegistry`**: resolves active definitions by `(SessionKey, profileId)` and pinned historical versions by `(version, expectedFingerprint)`. `InMemoryRunProfileRegistry` uses atomic immutable snapshots, enforces immutability per `(scope, profileId, version)`, and records tenant tombstones so revoked tenant profiles never fall back to global entries.
- **Three-state `AccessScope`**: distinguishes `ALL`, `NONE`, and `ONLY(ids)` (`only(Set.of())` normalizes to `NONE`), eliminating empty-set allowlist privilege escalation.
- **`ProfileCeiling` & declarative `ApprovalConstraints`**: caps models, tool/MCP `AccessScope`, budgets, `maxTurns`, and approval rules across dynamic profiles. `ApprovalPolicy.tighten(ApprovalConstraints)` only tightens (union `requiredTools`, shortest effective timeout, mandatory runtime `ApprovalArgumentProjector` redaction floor, and canonical SHA-256 `policyRevision`).
- **Scoped diagnostics**: alongside static `validate()` / `describe()`, call `runtime.validateProfile(sessionKey, profileId)` and `runtime.describeProfile(sessionKey, profileId)`.

## 5. `AgentRuntime.Builder` Quick Reference

| Method | Default | Description |
| --- | --- | --- |
| `.model(ModelRef)` | Required (unless via `profile`) | Default primary model |
| `.store(AgentStore)` | `InMemoryAgentStore` | Persistence backend (Memory / JSONL / JDBC) |
| `.outputContract(OutputContract<?>)` | Empty | Pre-register contract (required for cross-process restart recovery) |
| `.systemPrompt(String)` / `.promptSection(name, order, content)` | Empty | Base system prompt and ordered prompt sections |
| `.tool(AgentTool)` / `.toolsFromObject(Object)` | Empty | Register programmatic or `@JaTool` tools |
| `.extension(AgentExtension)` | Empty | Mount MCP / Skills / Workspace extensions |
| `.middleware(AgentMiddleware)` / `.operationalMetrics(...)` | Empty | Mount middleware and the 7 live operational metrics |
| `.budget(RunBudget)` / `.loopGuardPolicy(...)` / `.admissionPolicy(...)` | See above | Budget, loop-guard, and admission governance |
| `.autoRecovery(boolean)` / `.recoveryInterval(Duration)` | `false` / `30s` | Background crash recovery scanner |
| `.executingClaimLease(Duration)` / `.shutdownTimeout(Duration)` | `5m` / `5s` (`60s` / `15s` in Starters) | Execution lease and graceful shutdown timeout |

## 6. 27 `AgentEvent` Types & Authoritative Delivery

Ja models every observable runtime fact as `sealed interface AgentEvent` with **27 immutable records**. Except for high-frequency `MessageDelta` and `ToolExecutionUpdate`, all **25** others are persisted milestones (`isMilestone() == true`).

| Group | Event Types (`eventType` wire name) | Milestone |
| --- | --- | --- |
| **Run & Turn** | `RunStarted`, `TurnStarted`, `TurnEnd`, `RunCompleted`, `RunFailed` | Yes |
| **Model & Messages** | `ModelCallStarted`, `ModelCallEnded`, `MessageStart`, `MessageEnd`, `DraftReset` | Yes |
| **High-Freq Deltas** | `MessageDelta`, `ToolExecutionUpdate` | **No** |
| **Tools & Unknown** | `ToolExecutionStart`, `ToolExecutionEnd`, `ToolOutcomeUnknown`, `ToolOutcomeResolved` | Yes |
| **Context & Compaction** | `ContextUsageUpdated`, `ContextCompactionStarted`, `ContextCompactionEnded` | Yes |
| **Suspension & Resume** | `SuspensionOpened`, `SuspensionItemResolved`, `RunSuspended`, `RunResumed` | Yes |
| **Governance & Sub-runs** | `BudgetUpdated`, `LoopGuardTriggered`, `OutputCorrectionRequested`, `SubRunEnded` | Yes |

### `DeliveryMode` & `EventDeliveryOptions`

- Every frame carries a 3-segment cursor ID (`journalCursor:streamEpoch:liveSequence`) and **`deliveryMode: REPLAY | LIVE`** (`LiveRunEvent`).
- Tune backpressure, paging, and connection lifetime via `EventDeliveryOptions(subscriberBufferSize, replayPageSize, journalPollInterval, heartbeatInterval, maxSubscriptionLifetime)`.
- During replay, `EventDelivery` skips historical `run.suspended` and `tool.outcome_unknown` milestones that have already been recovered until reaching the authoritative DB state.
