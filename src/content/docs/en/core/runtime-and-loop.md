---
title: Runtime, Dual Loop & Events
description: 6-phase RunEngine, Steering/Follow-up queues, RuntimeState drain(), CostPolicy, PendingQueuePolicy, and 27 typed AgentEvents.
---

<!-- @author kongweiguang -->

`AgentRuntime` transitions through `RuntimeState` (`RUNNING` → `DRAINING` → `CLOSING` → `CLOSED`). Call `runtime.drain(Duration)` before `close()` during rolling deployments.

```mermaid
flowchart TD
    P1["1. PREPARE_TURN"] --> P2["2. CALL_MODEL"] --> D1{"Tool calls?"}
    D1 -- Yes --> P3["3. PREPARE_TOOLS (PrepareToolBatch)"] --> D2{"Suspend?"}
    D2 -- Yes --> SUSP["SUSPENDED (release lease)"]
    D2 -- No --> P4["4. EXECUTE_TOOLS (fence + original order)"] --> P1
    D1 -- No --> P5["5. FINALIZE_TURN"] --> P6["6. FINALIZE_RUN"]
```

## Key APIs & Defaults

- **Queues** (`io.github.kongweiguang.ja.agent.run.QueueDrainMode`): `SteeringQueue` (inner loop) and `FollowUpQueue` (outer loop), bounded by `PendingQueuePolicy.defaults()` (`64` items, `2 MiB`).
- **Profile defaults**: `session.startWithProfileDefaults(ProfileRunRequest.of("default", userMessage))`.
- **Budget & cost**: `RunBudget.effectiveCostPolicy()` promotes to `CostPolicy.REQUIRE_PRICING` whenever `maxCost` is configured.
- **Event delivery**: `DeliveryMode` (`REPLAY` | `LIVE`), `LiveRunEvent`, `EventDeliveryOptions`, and dual-cursor `journalCursor:streamEpoch:liveSequence`.
- **27 `AgentEvent` records**: 25 persistent milestones + 2 live deltas (`MessageDelta`, `ToolExecutionUpdate`).
