---
title: Architecture & Philosophy
description: Core mental model, 14-project reactor layout, 1:1 capability-first packages, and 8 runtime invariants of Ja 1.0.
---

<!-- @author kongweiguang -->

**Ja** is a minimal, pure **Java 21** backend AI Agent runtime framework (Apache-2.0) inspired by Pi's dual-loop architecture. Core modules (`ja-ai`, `ja-agent-core`) have **zero Spring, Solon, JDBC, or Micrometer dependencies**.

## Core Mental Model

```mermaid
flowchart LR
    RT["AgentRuntime<br/>(1 per app · shared · drainable)"]
    SS["AgentSession<br/>(SessionKey tenant/user/session)"]
    RUN["AgentRun&lt;T&gt;<br/>(state · events · result · abort)"]
    ES["EventStream<br/>(bounded replay + live)"]
    RT --> SS --> RUN --> ES
```

1. **One `AgentRuntime` per application**: Create at startup, call `runtime.drain(Duration)` then `runtime.close()` on shutdown. Never instantiate per HTTP request.
2. **Sessions per authorized `SessionKey(tenantId, userId, sessionId)`**: Serialized per session, parallel across sessions.
3. **Runs decoupled from HTTP/SSE**: Closing an SSE stream only releases that subscriber; never abort a run on disconnect.

## 8 Runtime Invariants

1. **Single-session serial, cross-session parallel** — zero `ThreadLocal` core state; explicit context flows across virtual threads.
2. **Pi dual loop & bounded dual queues** — `SteeringQueue` (inner loop) and `FollowUpQueue` (outer loop) with `PendingQueuePolicy` (`64` items / `2 MiB`).
3. **Durable tool batches & original order** — every batch commits `RunCommit.PrepareToolBatch` before execution and verifies `ExecutionFence` before side effects.
4. **Never execute truncated calls** — `StopReason.LENGTH` and premature Gemini EOF (`C0200`) never execute partial tool calls.
5. **Abort protocol closure** — cancellation closes open suspensions and appends aborted `ToolResultMessage` entries; ambiguous side effects transition to `OUTCOME_UNKNOWN`.
6. **Head+tail large output protection** — `DefaultToolOutputProjector` caps individual tool output at `64 KiB / 2,000 lines` while honoring `prunable = false`.
7. **Tree Session + CAS** — append-only entries, zero-copy `branch(entryId)`, optimistic locking (`A0409` on conflict).
8. **Bounded backpressure, keepalive & redaction** — isolated subscriber queues, terminal signals decoupled from the 256-event history buffer, and recursive secret redaction.

## Next Steps

- [Quickstart](/en/guide/quickstart) · [Spring Boot](/en/guide/spring-boot) · [Solon](/en/guide/solon) · [Cookbook](/en/guide/cookbook) · [Modules & Dependencies](/en/reference/modules-and-deps)
