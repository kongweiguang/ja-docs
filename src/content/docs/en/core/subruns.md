---
title: Sub-runs & Delegation
description: Spawn isolated child sessions with durable depth/concurrency limits, built-in delegation tools, and AgentAsTool.
---

<!-- @author kongweiguang -->

```java
ChildRunHandle<String> child = session.spawnChild(
        parentRunId, ChildRunRequest.isolated("Summarize root cause from these logs"));
String summary = child.result().toCompletableFuture().join().summaryText();
```

- **Built-in delegation tools** (`enableSubtaskTool(true)`): `delegate_subtask`, `get_subtask_result`, `wait_subtasks` (uses `CHILD_WAIT` suspension, releasing leases), and `cancel_subtask` (returns `CancelResult`).
- **`AgentAsTool`**: Wrap any `RunProfile` as a callable tool.
- **Default `SubRunPolicy`**: `maxDepth = 2`, `maxConcurrentChildren = 4`, `inheritAttachments = false`, enforced transactionally via `store.admitChildRun(...)`.
