<!-- @author kongweiguang -->

# Runtime, Dual Loop & Events

Every run—initial prompt, HITL resume, child wake-up, or crash recovery—advances through the single deterministic **`RunEngine.advance(...)`** state machine across 6 phases:

```text
PREPARE_TURN → CALL_MODEL → PREPARE_TOOLS → EXECUTE_TOOLS → FINALIZE_TURN → FINALIZE_RUN
```

## Dual Queues: Steering vs Follow-up

- **`session.steer(UserMessage)`**: Drained between tool execution and the next model call (`ONE_AT_A_TIME` or `ALL`), letting users redirect an active run mid-flight.
- **`session.followUp(UserMessage)`**: Drained when the inner tool loop completes naturally, queueing subsequent tasks before the run finishes.

## Multi-Profile Routing & Governance

- **`RunProfile` & `TurnPlanner`**: Register multiple named profiles (each with its own `defaultModel`, `candidateModels`, `systemPrompt`, `allowedTools`, `defaultBudget`, `loopGuardPolicy`, `thinkingLevel`, and `subRunPolicy`), and select them per request via `RunRequest.builder().profileId(...)`.
- **`RunBudget`**: Enforces caps on `maxModelCalls`, `maxToolCalls`, `maxInputTokens`, `maxOutputTokens`, `maxTotalTokens`, `maxActiveDuration`, `deadline`, and `maxCost`.
- **`LoopGuardPolicy`**: Detects repeated identical tool calls (default `repeatThreshold=3` in `windowSize=8`) or consecutive failures (`3`), injecting a self-correction hint before terminating. Exempts `ask_user` and `wait_subtasks`.
- **`ExecutionAdmissionPolicy`**: Bounds concurrent runs globally (`64`), per tenant (`16`), tools per run (`4`), and tools globally (`32`).

## 27 Typed `AgentEvent` Variants & `EventDelivery`

`AgentEvent` is a sealed interface with 27 immutable records. Only `MessageDelta` and `ToolExecutionUpdate` are live-only; the other **25 milestone events** persist to `RunEventJournal` for reconnectable replay. `EventDelivery` uses subscribe-before-replay with the 3-part cursor `journalCursor:streamEpoch:liveSequence` and emits explicit `stream.gap` frames when buffers overflow or server epochs advance.
