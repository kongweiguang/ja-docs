---
title: Changelog & v1.0 Migration
description: Full Ja 1.0.0 production-hardening changelog and 0.3.x migration guide.
---

<!-- @author kongweiguang -->

## [1.0.0] — 2026-12-22

- **Lifecycle & Governance**: `RuntimeState` (`RUNNING`, `DRAINING`, `CLOSING`, `CLOSED`), `AgentRuntime.drain(Duration) -> DrainResult`, `PendingQueuePolicy` (`64` items / `2 MiB`), `CostPolicy` (`REQUIRE_PRICING` auto-promoted with `maxCost`), `startWithProfileDefaults`, and `C0409` (`RUN_ADMISSION_OUTCOME_UNKNOWN`).
- **Durability & Schema**: `CancelResult`, `RenewResult` (`RENEWED` / `CANCEL_REQUESTED` / `FENCE_LOST`), `RecoveryCursor`, `DueSuspensionCursor`, `RetentionBatchResult`, `ja_schema_version`, `JdbcAgentSchema.ddlScript(JdbcDialect)`, and `JdbcSkillSchema.ddlScript(Dialect)`.
- **AI & Event Delivery**: `ModelEventSink` + 3-arg `ModelProvider.stream(...)`, `OkHttpTransportOptions`, `RetryDecision`, `ToolCall.thoughtSignature`, Gemini explicit `finishReason` (`C0200`), `DeliveryMode` (`REPLAY` | `LIVE`), `LiveRunEvent`, and `EventDeliveryOptions`.
- **Security & Observability**: Sealed `ToolOrigin`, MCP `McpEndpointPolicy` / `DispatchState` / `onSnapshotChanged`, Skills `onSnapshotChanged`, `WorkspacePolicy.maxScannedEntries` (`10_000`), `DockerSecurityPolicy`, `OtelExecutionTraceBridge`, and **7 new operational metrics (37 total)**.
- **Starters**: `ModelRouteResolver`, `store.type=jdbc` (`auto-install-schema=false`), tri-state `autoRecovery`, `model.temperature`, `http.*`, `sse.max-timeout`, and `JaAgentHealthIndicator`.

See [Chinese Changelog](/reference/changelog) for the complete `0.3.x` → `1.0.0` migration table.
