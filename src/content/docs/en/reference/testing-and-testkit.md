---
title: Testkit & StoreContract
description: Deterministic zero-credential testing with ScriptedModelScenario, RecordingTool, ApprovalScenario, ManualClock, FaultInjectingStore, and StoreContract.
---

<!-- @author kongweiguang -->

Add `io.github.kongweiguang:ja-agent-testkit:1.0.0` (`<scope>test</scope>`).

- **`ScriptedModelScenario`**: Script multi-turn text deltas, tool calls, `LENGTH` truncations, and errors.
- **`RecordingTool`**: Capture calls and arguments with customizable responses and faults.
- **`ApprovalScenario`**: `awaitSuspended`, `approveAll`, `denyAll`, `submitInput`.
- **`ManualClock`**: Advance lease and approval expiries deterministically without `Thread.sleep`.
- **`FaultInjectingStore`**: Inject pre/post-commit faults to test crash recovery and `OUTCOME_UNKNOWN`.
- **`StoreContract`**: JUnit 5 contract suite covering all 5 `AgentStore` ports, `RenewResult`, `CancelResult`, cursors, and retention batch cleanup.
