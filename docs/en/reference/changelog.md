<!-- @author kongweiguang -->

# Changelog & v1.0.0 Migration Guide

## [1.0.0] — Unified Architecture & Full Extension Ecosystem

- Unified 6-phase `RunEngine` with atomic `RunCommit.PrepareToolBatch` for both ordinary and suspended tool batches, `IntentFenceLostException` hard blocking, automated crash recovery, and `OUTCOME_UNKNOWN` operator reconciliation.
- Unified `SuspensionBatch` for tool approval, built-in `ask_user` forms, and `wait_subtasks` child waits.
- Added `GoogleGeminiProvider`, `RunProfile`, `TurnPlanner`, `FallbackModelRouter`, `RunBudget`, `LoopGuardPolicy`, `ExecutionAdmissionPolicy`, `PromptCachePolicy`, and `AgentAsTool`.
- Added 4 new modules (`ja-agent-skills-jdbc`, `ja-agent-workspace`, `ja-agent-sandbox-docker`, `ja-agent-testkit`), standalone `ja-bom`, and grouped `extensions/` + `starters/` layout (14 reactor projects).
- Upgraded `ja-agent-store-jdbc` to 10 normalized `ja_*` tables with strict MySQL 8.4 `utf8mb4_0900_bin` (`NO PAD`) verification.

### Breaking Changes from `0.3.x`

| `0.3.x` | `1.0.0` |
| --- | --- |
| `io.github.kongweiguang.ja.{store.jdbc,skills,mcp,observability,spring,solon}` | `io.github.kongweiguang.ja.agent.{store.jdbc,skills,mcp,observability,spring,solon}` |
| `.domain.` / `.application.` / `.infrastructure.` subpackages | Capability-first flat packages |
| `InMemorySessionStore` / `JsonlSessionStore` / `JdbcSessionStore` / `JdbcSessionSchema` | `InMemoryAgentStore` / `JsonlAgentStore` / `JdbcAgentStore` / `JdbcAgentSchema` |
| `.sessionStore(store)` | `.store(store)` |
| `StructuredAgentRun<T>` | Unified `AgentRun<T>` |
| `agent.approval.*` / `pendingApprovals()` / `session.resume(...)` | `agent.suspension.*` / `session.openSuspension(runId)` / `session.submitSuspension(...)` |
| 6 legacy JDBC tables | 10 unified `ja_*` tables (legacy tables fail fast on `install`/`verify`) |

## [0.3.2] — 2026-12-22
- Added 3-tier progressive context compaction (`ObservationPruner`, `CompactionPlanner`, `ContextOverflowClassifier`), `UsageAnchor` calibration, and `DeterministicSummaryGenerator` / `ModelSummaryGenerator`.

## [0.3.1] — 2026-12-22
- Added `ja-agent-solon-starter` (Solon `4.1.1`) and official AI coding `SKILL.md`.

## [0.3.0] — 2026-12-22
- Initial Maven Central release (7 library modules).
