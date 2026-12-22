<!-- @author kongweiguang -->

# Runtime and the Pi dual loop

## Runtime, session, run

| Type | Responsibility |
| --- | --- |
| `AgentRuntime` | Freezes model routing, tools, middleware, stores, queue policies, and extensions; owns shared execution resources |
| `AgentSession` | A tenant-scoped facade for prompts, history, approvals, and child tasks |
| `AgentRun` | Identity, state, replayable events, terminal result, and cooperative abort for one execution |

A runtime is normally application-scoped. A session is opened by `SessionKey(tenantId, userId, sessionId)`. Execution is serial within a session and parallel across independent sessions.

## Two loops, two queues

```text
Outer loop: accept prompt ─ run inner loop ─ drain FollowUpQueue ─ next run / finish
                              │
Inner loop: model ─ preflight ─ tool batch ─ results ─ model
                              ↑
                   SteeringQueue feeds the current run
```

`SteeringQueue` injects guidance into an active inner loop. `FollowUpQueue` starts later user turns after natural completion. Each queue supports `QueueDrainMode.ALL` or `ONE_AT_A_TIME`; the default is one message per drain.

## Runtime invariants

1. Session work is serial; separate sessions can run concurrently on JDK 21 virtual threads.
2. Steering is handled by the inner loop; follow-ups are handled by the outer loop.
3. Schema checks, guardrails, middleware, and approval freezing precede tool side effects; parallel results commit in the model's original call order.
4. A length-truncated model response never executes its tool calls.
5. Cancellation closes visible but unexecuted calls with aborted results.
6. Tool output defaults to 64 KiB / 2,000 lines, with UTF-8-safe head and tail cropping; non-prunable results are retained.
7. Session entries are append-only; branch changes the tip and stale CAS writes fail.
8. Each event subscriber has a bounded queue; slow subscribers are detached, and SSE disconnects do not cancel the run.

`AgentRun.events()` exposes an `EventStream<AgentEvent, AgentResult>` with replay history, result completion, and cancellation. A stream subscription and run lifetime are separate resources.

[HITL approval](/en/core/hitl-approval) · [Structured output](/en/core/structured-output)
