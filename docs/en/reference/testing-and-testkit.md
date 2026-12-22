<!-- @author kongweiguang -->

# Deterministic Testing & Testkit (`ja-agent-testkit`)

Add `io.github.kongweiguang:ja-agent-testkit:1.0.0` with `<scope>test</scope>` for fast, credential-free, deterministic testing:

| Utility | Purpose |
| --- | --- |
| `ScriptedModelScenario` | Scripted `ModelProvider` for streamed text chunks, tool calls, `LENGTH` truncation, errors & request assertions |
| `RecordingTool` | Captures all tool invocations with per-call responses, delays, and fault injection |
| `ApprovalScenario` | Helpers for `awaitSuspended`, `approveAll`, `denyAll`, and `submitInput` |
| `ManualClock` | Deterministic `Clock` with `advance(Duration)` for lease expiry and approval timeouts without `Thread.sleep` |
| `FaultInjectingStore` | Injects one-shot or persistent failures before/after specific `RunCommit` types or reads |
| `AgentEventAssertions` | Fluent assertions (`assertCompleted`, `assertFailed`, `assertNoDanglingToolCalls`, `assertOrder`) |
| `StoreContract` | JUnit 5 conformance suite covering all 5 `AgentStore` ports for custom store implementations |
