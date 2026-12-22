<!-- @author kongweiguang -->

# Architecture & Philosophy

**Ja** is an Apache-2.0 backend AI Agent runtime written in **pure Java 21**. It brings Pi's minimal runtime philosophy—dual-loop execution, append-only tree sessions, steering/follow-up queues, and lazy `SKILL.md` loading—to production Java services with **zero Rust, zero Node.js, and zero vendor LLM SDK lock-in**.

## Mental Model

```text
AgentRuntime  (1 singleton per app, thread-safe, holds frozen config, providers, store & extensions)
  └── AgentSession  (addressed by SessionKey(tenantId, userId, sessionId), serialized per session)
        └── AgentRun<T>  (1 per prompt/start, exposes state(), events(), result(), abort())
              └── EventStream<AgentEvent, AgentResult<T>>  (bounded per-subscriber replay + live stream)
```

- **Create one shared `AgentRuntime` per application** and close it on shutdown. Never instantiate an `AgentRuntime` per HTTP request.
- **Open `AgentSession` per request** after authorizing tenant and user identity server-side (`new SessionKey(tenantId, userId, sessionId)`).
- **Runs are decoupled from client connections**: SSE disconnects release the subscriber handle without aborting background runs.

## Repository & Module Layout (14 Projects / 12 Libraries)

Every module's root package aligns 1:1 with its Maven artifact ID (`ja-ai` → `io.github.kongweiguang.ja.ai`, `ja-agent-*` → `io.github.kongweiguang.ja.agent.*`):

- **Core**: `ja-bom`, `ja-ai`, `ja-agent-core`, `ja-agent-testkit`
- **Extensions (`extensions/`)**: `ja-agent-store-jdbc`, `ja-agent-mcp`, `ja-agent-skills`, `ja-agent-skills-jdbc`, `ja-agent-workspace`, `ja-agent-sandbox-docker`, `ja-agent-observability`
- **Starters (`starters/`)**: `ja-agent-spring-boot-starter` (Spring Boot `3.5.14`), `ja-agent-solon-starter` (Solon `4.1.1`)

`ja-ai` and `ja-agent-core` have **zero Spring, Solon, JDBC, YAML, or Micrometer dependencies**. Maven Enforcer explicitly bans `tools.jackson.core:*`, `com.openai:*`, and `com.anthropic:*`.

## 8 Runtime Invariants

1. **Per-session serialization, cross-session parallelism**: No `ThreadLocal` runtime state; `RunContext`, `ToolCallContext`, and `CancellationToken` flow explicitly across JDK 21 virtual threads.
2. **Pi dual loop & split queues**: Inner loop executes tool batches and drains `SteeringQueue`; outer loop drains `FollowUpQueue` upon natural completion (`ONE_AT_A_TIME` or `ALL`).
3. **Unified durable tool batches**: Every tool batch (ordinary or suspended) atomically commits `RunCommit.PrepareToolBatch` before side effects start. Losing the lease fence raises `IntentFenceLostException` and hard-blocks execution. Parallel results commit strictly in model call order.
4. **Never execute truncated tool calls**: `StopReason.LENGTH` returns structured errors back to the model instead of running malformed calls.
5. **Protocol-closed cancellation**: Aborting closes open suspension batches and writes synthetic cancelled `ToolResultMessage` entries so history never contains dangling tool calls.
6. **Bounded tool output projection**: `DefaultToolOutputProjector` caps outputs at 64 KiB / 2,000 lines using UTF-8-safe head+tail truncation (respecting `prunable = false`).
7. **Append-only Tree Session + CAS**: `branch(entryId)` moves `tip` without copying entries; conflicts fail explicitly with `SessionConflictException` (`A0409`).
8. **Bounded backpressure & recursive redaction**: Isolated per-subscriber queues prevent slow consumers from stalling producers; outgoing wire frames and errors sanitize credentials automatically.
