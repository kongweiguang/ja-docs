---
title: Changelog & v0.3.4 Migration
description: Ja 0.3.4 changelog (StdioMcpClient closure, shared AgentRuntime with dynamic versioned RunProfile, 3-state AccessScope) and prior upgrade guides.
---

<!-- @author kongweiguang -->

## [0.3.4] — 2026-12-24 (StdioMcpClient Closure & Dynamic Versioned RunProfile)

### Added
- **Complete stdio MCP client & shared protocol layer (`ja-agent-mcp`)**: Added **`StdioMcpClient`** (`McpClient`, `McpResourceClient`, `McpPromptClient`), **`McpServerConfig.stdio(...)`** (percent-encoded opaque `stdio:<id>` URIs), **`McpExtension.stdio(...)`** (`ResourceOwnership.OWNED`), `McpClient.environmentFingerprint()`, `StdioMcpTransport.environmentFingerprint()`, composition helpers `McpProtocolOperations` / `McpExchange`, and generation-bound `StdioSession` (single-flight per-generation handshakes and restart tool-schema drift checks).
- **Dynamic versioned `RunProfile` on shared `AgentRuntime` (`ja-agent-core`)**: Added **`RunProfileResolver`** SPI, **`InMemoryRunProfileRegistry`** (atomic immutable snapshots, per-version immutability, historical recovery retention, and tenant revocation tombstones), **`ProfileCeiling`**, three-state **`AccessScope`** (`ALL` / `NONE` / `ONLY`), declarative **`ApprovalConstraints`** with **`ApprovalPolicy.tighten(...)`**, pure-dynamic `AgentRuntime` mode, and scoped `validateProfile(SessionKey, String)` / `describeProfile(SessionKey, String)`.

### Changed & Fixed
- Extended `RunProfile`, `RunProfileSnapshot`, `RunFingerprints`, and `StoreRecordCodec` (**zero JDBC DDL changes**, backward-compatible v2/v3 JSON decoding and fingerprint checks) with `version`, `toolScope`, `mcpServerScope`, `contextPolicy`, `approvalConstraints`, `maxTurns`, and `fingerprintVersion`.
- `RecoveryValidator` separates pinned historical definition checks from active authorization/ceilings (fail-closed on revocation/deletion; non-terminal `PROFILE_RESOLVER_UNAVAILABLE` on transient errors); `DefaultSubRunExecutor` resolves child profiles with `SessionKey`, preserves real versions, and inherits/tightens parent constraints.
- Unified JSON-RPC envelope validation and canonical ID matching across HTTP and stdio transports (preventing padded ids like `"01"` from colliding with `1`), classifying pre-execution protocol errors (`-32700`, `-32600`, `-32601`, `-32602`) as definitive rejections and server/internal errors (`-32603`, `-32000..-32099`) as `OUTCOME_UNKNOWN`.
- Eliminated empty-set allowlist privilege escalation via three-state `AccessScope`, removed silent `resolveProfileOrDefault` recovery fallbacks in `AgentSession`, enforced the runtime `ApprovalArgumentProjector` redaction floor in `ToolBatchPreflight`, propagated per-run `effectiveApprovalPolicy` / `effectiveContextPolicy` / `effectiveMaxTurns` across `RequestPlanner` / `RunEngine` / `ToolBatchPreflight` / `ToolBatchExecutor` / durable abort, and decoupled caller-request fingerprints so `operationKey` retries survive profile hot-updates.

## [0.3.3] — 2026-12-24 (Unified Architecture & Production-Hardened Release)

### Added
- **Runtime lifecycle & governance**: `RuntimeState` (`RUNNING` / `DRAINING` / `CLOSING` / `CLOSED`), two-phase graceful **`AgentRuntime.drain(Duration) -> DrainResult`**, `ExecutionAdmissionController.tryAcquireRun(String)`, bounded **`PendingQueuePolicy`** (default `64` items / `2 MiB`), **`CostPolicy`** (`TRACK_IF_AVAILABLE` / `REQUIRE_PRICING`), `AgentSession.startWithProfileDefaults(ProfileRunRequest)`, and **`JaErrorCode.RUN_ADMISSION_OUTCOME_UNKNOWN` (`C0409`)**.
- **Durable cancellation, cursors & schema versioning**: `CancellationIntent`, `CancelRequest`, `CancelResult`, `LeaseStatus` (`RENEWED` / `CANCEL_REQUESTED` / `FENCE_LOST`), `RenewResult`, `RecoveryCursor`, `DueSuspensionCursor`, `RetentionBatchResult`, `ja_schema_version` (`'agent-store'` / `'agent-skills'`), `JdbcAgentSchema.ddlScript(JdbcDialect)`, and `JdbcSkillSchema.ddlScript(Dialect)`.
- **AI transport & streaming contracts**: **`ModelEventSink`** and 3-arg `ModelProvider.stream(req, cancel, ModelEventSink)`, **`OkHttpTransportOptions`** (`10s/120s/30s/null/128/64/16/5m`), `RetryPolicy.evaluate(RetryContext) -> RetryDecision`, and nullable `ToolCall.thoughtSignature`.
- **Authoritative event delivery**: `DeliveryMode` (`REPLAY` | `LIVE`), `LiveRunEvent`, `JournalCatchUpCoordinator`, and `EventDeliveryOptions`; `EventDelivery.parseCursor` accepts both dual cursors and plain non-negative integer journal cursors.
- **Security, isolation & observability**: sealed **`ToolOrigin`** (`Local` / `Extension` / `Mcp`), MCP `DispatchState` / `McpEndpointPolicy` / `onSnapshotChanged`, Skills `onSnapshotChanged`, `WorkspacePolicy.maxScannedEntries` (`10_000`), **`DockerSecurityPolicy`** (`--cap-drop=ALL`, `no-new-privileges`, `--pids-limit=256`, `network=none`), auto-wired `OtelExecutionTraceBridge`, and **7 live operational metrics** (**37 total**).
- **Starters & release engineering**: `ModelRouteResolver`, unified 4-protocol + `base-url` routing (unconditionally rejecting removed `endpoint` / `model-endpoint` keys including blank values and Solon literal keys), `anonymous` / `model-anonymous` keyless local endpoint flags, `ja.agent.store.type=jdbc` (default `auto-install-schema=false`), tri-state `Boolean autoRecovery`, `model.temperature`, `http.*`, `sse.max-timeout`, `JaAgentHealthIndicator` (with `Supplier<AgentRuntime>` for hot-swapped runtimes), `EventDelivery.publishLive` (atomic cross-generation monotonic live delivery), `ModelProvider.hasCredential` (provider-owned credential validation for standalone summary providers), `AgentExtension.borrowed(...)`, multi-currency `RunStateSummary` (single `REPEATABLE READ` read-only snapshot in JDBC), `AgentSession.cancel`/`cancelChild` and `StoredRun.effectiveState()`, plus `publish.yml` single-build signing + GPG verification + SHA-256 manifest + Sonatype Central bundle upload/polling.

### Changed & Fixed
- `RunBudget.effectiveCostPolicy()` promotes to `REQUIRE_PRICING` when `maxCost` is set; `ModelProperties.credentialId` defaults to `null`; `OkHttpStreamableTransport` disables redirects by default; `McpServerConfig.toString()` redacts header values.
- `QueueDrainMode` moved to `io.github.kongweiguang.ja.agent.run`; `DefaultEventStream` decoupled terminal completion from the 256-item history buffer; `GoogleGeminiProvider` requires explicit terminal `finishReason` (premature EOF reports `C0200`); `EventDelivery` skips already-recovered historical `run.suspended` / `tool.outcome_unknown` milestones.
- Fixed `RunRecoveryScanner` boundary stability, exact future-identity HITL deadline revalidation against concurrent cancel/resolve, full-transaction owned-extension failure cleanup without closing already-registered instances, lease renewal during concurrent cancel, `OUTCOME_UNKNOWN` coexistence guards, clamped command timeouts, and pre-persistence cancellation reason sanitization.

### Migrating from `0.3.0–0.3.2` to `0.3.3`

| Area | Legacy `0.3.0–0.3.2` | New `0.3.3` |
| --- | --- | --- |
| Extension & starter root packages | `ja.{store.jdbc,skills,mcp,observability,spring,solon}` | **`ja.agent.{store.jdbc,skills,mcp,observability,spring,solon}`** |
| Store classes | `InMemorySessionStore` / `JsonlSessionStore` / `JdbcSessionStore` | **`InMemoryAgentStore`** / **`JsonlAgentStore`** / **`JdbcAgentStore`** |
| Builder store setter | `.sessionStore(store)` | **`.store(store)`** |
| Start with idempotency key | `session.prompt(text, opKey)` | **`session.start(RunRequest.builder().text(text).operationKey(opKey).build())`** |
| Structured run return | `StructuredAgentRun<T>` / `.structuredResult()` | Unified **`AgentRun<T>`** / **`.result()`** |
| HITL approval suspend/resume | `agent.approval.*` / `pendingApprovals()` / `resume(...)` | **`agent.suspension.*`** / **`openSuspension(runId)`** / **`submitSuspension(...)`** |
| `QueueDrainMode` package | `ja.agent.internal.QueueDrainMode` | **`ja.agent.run.QueueDrainMode`** |
| JDBC schema | 6 legacy tables | **`ja_schema_version` + 10 unified tables** (fails fast on legacy tables) |

## [0.3.2] — 2026-12-22
- Added 3-tier progressive context compaction (`ObservationPruner` / `CompactionPlanner` / `ContextOverflowClassifier` / `UsageAnchor`).

## [0.3.1] — 2026-12-22
- Added `ja-agent-solon-starter` and official `SKILL.md`.

## [0.3.0] — 2026-12-22
- First Maven Central release of the pure Java 21 backend Agent runtime (7 initial library modules).
