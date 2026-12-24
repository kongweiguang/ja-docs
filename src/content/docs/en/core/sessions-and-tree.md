---
title: Tree Sessions & Compaction
description: Multi-tenant SessionKey, append-only tree sessions with zero-copy branching, PromptSection ordering, and 3-tier progressive compaction.
---

<!-- @author kongweiguang -->

All persistent state is isolated by **`SessionKey(tenantId, userId, sessionId)`**. Sessions are append-only trees (`MESSAGE`, `COMPACTION`, `BRANCH_SUMMARY`, `CUSTOM`); `session.branch(entryId)` moves only `tipEntryId` under CAS optimistic locking (`A0409` on conflict).

:::caution[`PromptSection` Argument Order]
Use **`new PromptSection(name, order, content)`** — `order` comes **before** `content`.
:::

## 3-Tier Progressive Compaction

1. **Tier 1 (`ObservationPruner`)**: Request-local masking of old tool outputs (respects `prunable = false`, zero DB mutation).
2. **Tier 2 (`CompactionPlanner` + `SummaryGenerator`)**: Atomic-turn/split-turn cut committed as a `COMPACTION` entry (`DeterministicSummaryGenerator` or `ModelSummaryGenerator`).
3. **Tier 3 (`ContextOverflowClassifier`)**: Bounded reactive overflow compaction retry on `C0212` / `A0413` (default `1` attempt).
