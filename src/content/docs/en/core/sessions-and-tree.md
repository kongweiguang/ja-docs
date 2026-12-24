---
title: Tree Sessions & Compaction
description: Master multi-tenant SessionKey, append-only Tree Sessions, zero-copy branching, CAS optimistic locking, and 3-tier progressive context compaction.
---

<!-- @author kongweiguang -->

Ja manages multi-tenant state evolution and backtracking with **append-only Tree Sessions + CAS optimistic locking**, and prevents context-window overflow on long-horizon tasks via **3-tier progressive context management**.

## 1. Multi-Tenant Identity: `SessionKey`

Every persisted entity in Ja is bound to the 3-tuple **`SessionKey(tenantId, userId, sessionId)`**:

```java
import io.github.kongweiguang.ja.agent.session.SessionKey;

SessionKey key = new SessionKey("tenant-acme", "user-42", "session-001");
SessionKey simple = SessionKey.of("session-001"); // shorthand for local demos; normalizes to "default"
```

## 2. Append-Only Tree Sessions & Zero-Copy Branching

```mermaid
flowchart LR
    R["root (User: Analyze Q3 report)"]
    E1["e1 (Assistant + ToolResult)"]
    E2["e2 (User: Break down by East region)"]
    E3["e3 (Assistant: East region analysis)"]
    E4["e4 (User: Break down by product line)"]
    E5["e5 (Assistant: Product line analysis) ★ tipEntryId"]
    R --> E1
    E1 --> E2 --> E3
    E1 --> E4 --> E5
```

- Entry types (`EntryType`): `MESSAGE`, `COMPACTION`, `BRANCH_SUMMARY`, `CUSTOM`.
- Zero-copy branching: `session.branch("e1")` updates only `tipEntryId` and `version` via CAS without duplicating history; version conflicts throw **`SessionConflictException` (`A0409`)**.

## 3. Context Assembly Order & `PromptSection`

During `PREPARE_TURN`, context is assembled in a stable order (friendly to Prompt Caching):
1. `SystemMessage`: base `systemPrompt` + `PromptSection` items sorted ascending by `order`.
2. Dynamic `ContextContributor` fragments (per-turn only, e.g. tenant-scoped Skills directory).
3. Effective conversation history (`COMPACTION` nodes map to non-privileged `<previous-context-summary>` `UserMessage` items).
4. Request-level `AgentMiddleware.transformContext(...)`.

:::caution[Watch the `PromptSection` constructor parameter order]
The constructor is **`new PromptSection(String name, int order, String content)`**—`order` comes **before** `content`!
:::

## 4. Three-Tier Progressive Context Compaction

```mermaid
flowchart TD
    T1["Tier 1: ObservationPruner (request-level old tool output pruning)<br/>Zero model calls · non-persistent · respects prunable=false"]
    D1{"Still above autoCompactThreshold (80%)?"}
    T2["Tier 2: CompactionPlanner + SummaryGenerator<br/>Atomic turn/Split-Turn cut · persists COMPACTION node"]
    D2{"Upstream still reports overflow (C0212 / A0413)?"}
    T3["Tier 3: ContextOverflowClassifier<br/>Reactive emergency compaction & retry (default max 1)"]

    T1 --> D1
    D1 -- Yes --> T2 --> D2
    D1 -- No --> D2
    D2 -- Yes --> T3
```

- **Usage calibration (`UsageAnchor`)**: calibrates token estimates boundedly from actual provider usage after each response.
- **Two summary generators**: `DeterministicSummaryGenerator` (default; zero-cost local tail retention) and `ModelSummaryGenerator` (chunked incremental, `ja.cacheRetention=none`, honors `CancellationToken` and `RunBudget.deadline`).

```java
import io.github.kongweiguang.ja.agent.context.CompactionOutcome;
import io.github.kongweiguang.ja.agent.context.CompactionRequest;
import io.github.kongweiguang.ja.agent.context.ContextBudget;
import io.github.kongweiguang.ja.agent.context.ContextPolicy;
import io.github.kongweiguang.ja.agent.context.DefaultCompactionStrategy;
import io.github.kongweiguang.ja.agent.context.SummaryGenerator;

ContextBudget budget = new ContextBudget(128_000, 8_192, 0.80, 4);
ContextPolicy policy = ContextPolicy.fromBudget(budget);

AgentRuntime runtime = Ja.agent()
        .model(model)
        .compaction(policy, new DefaultCompactionStrategy(SummaryGenerator.deterministic()))
        .build();

CompactionOutcome outcome = session.compact(CompactionRequest.manual("Preserve confirmed order IDs and refund rules"));
```
