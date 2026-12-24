---
title: Sub-runs & Delegation
description: Orchestrate multi-step and multi-specialist collaboration using isolated child runs, built-in delegation tools, and AgentAsTool under durable depth and concurrency limits.
---

<!-- @author kongweiguang -->

Ja 0.3.4 natively supports **sub-run collaboration**: spawning child runs with isolated session IDs and frozen context seeds, governed by durable depth, concurrency, tool allowlist, and attachment inheritance policies.

## 1. Isolation Model

```mermaid
flowchart LR
    P["Parent session / Run (depth = 0)"]
    AD["store.admitChildRun<br/>(atomic maxDepth & maxConcurrentChildren check)"]
    C["Child session / Run (depth = 1 · own RunProfile / OutputContract)"]
    W["Emit SubRunEnded · wake parent CHILD_WAIT"]
    P --> AD --> C --> W
```

## 2. Three Collaboration Patterns

### Pattern A: Code-Driven Orchestration (`spawnChild` & `waitForChildren`)

```java
import io.github.kongweiguang.ja.agent.output.OutputContracts;
import io.github.kongweiguang.ja.agent.subrun.ChildRunHandle;
import io.github.kongweiguang.ja.agent.subrun.ChildRunRequest;
import io.github.kongweiguang.ja.agent.subrun.ChildRunResult;

ChildRunHandle<String> child = session.spawnChild(
        parentRunId, ChildRunRequest.isolated("Investigate payment gateway timeout spikes in the last hour"));
ChildRunResult<String> res = child.result().toCompletableFuture().join();
System.out.println("Summary: " + res.summaryText()); // note summaryText(), not summary()

record SecurityAudit(boolean passed, String summary) {}
ChildRunHandle<SecurityAudit> auditChild = session.spawnChild(
        parentRunId,
        ChildRunRequest.<SecurityAudit>builder()
                .profileId("security-auditor")
                .task("Review SQL queries and permission rules in this change")
                .inheritContext(true)
                .output(OutputContracts.forRecord("security_audit_v1", SecurityAudit.class))
                .build());
```

### Pattern B: Model-Driven Delegation (`enableSubtaskTool(true)`)

Automatically registers 4 built-in tools: `delegate_subtask` (`NEVER`), `get_subtask_result` (`SAFE`), `wait_subtasks` (`SAFE`, suspends parent on `CHILD_WAIT` and releases lease), and `cancel_subtask` (`SAFE`, returns `CancelResult`).

### Pattern C: Specialist Wrapping (`AgentAsTool`)

```java
import io.github.kongweiguang.ja.agent.subrun.AgentAsTool;
import java.time.Duration;

AgentTool sqlExpert = AgentAsTool.builder("sql-expert")
        .description("Delegate complex slow-query analysis to the SQL specialist sub-agent")
        .timeout(Duration.ofSeconds(90))
        .build();
```

## 3. Default `SubRunPolicy` Admission Limits

| Parameter | Default | Description |
| --- | --- | --- |
| `maxDepth` | `2` | Max nesting depth (parent is `0`); `0` disables sub-runs |
| `maxConcurrentChildren` | `4` | Max simultaneously active children per parent |
| `inheritAttachments` | `false` | Whether to inherit multimodal attachment references |
| `allowedTools` | `Set.of()` | Tool allowlist intersected with the child's Profile |
