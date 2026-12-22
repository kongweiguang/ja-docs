<!-- @author kongweiguang -->

# Models, Tools & Context Compaction

## `ja-ai`: Provider-Neutral Streaming Layer

`ja-ai` ships 5 built-in streaming adapters over OkHttp `4.12.0` and Jackson `2.19.4`:
- `ModelRef.openAi(model)` (`openai-completions`)
- `ModelRef.openAiResponses(model)` (`openai-responses`)
- `ModelRef.anthropic(model)` (`anthropic-messages`)
- `ModelRef.gemini(model)` (`google-gemini`)
- `ModelRef.openAiCompatible(provider, model, baseUrl, credentialId)` (DeepSeek, Qwen, local gateways)
- `ModelRef.mock(model)` (`mock`)

Secrets are resolved exclusively via `CredentialResolver` (default `Credentials.fromEnvironment()`). `FallbackModelRouter` fails over to candidate models on retryable upstream errors only before visible output is emitted.

## Tools, Guardrails & Middleware

- **Define tools** with `@JaTool` / `@JaParam` (compile with `-parameters`; automatically injects `ToolCallContext`, `CancellationToken`, `ToolUpdateSink`), programmatic `Tools.define(...)`, or custom `AgentTool` SPI (including `environmentFingerprint()`).
- **`ToolGuardrail`**: Evaluates before every tool call and returns `Allow`, `Deny(reason)`, `Transform(arguments)`, `AskApproval(reason, summary)`, or `AskInput(title, description, schema)`.
- **`AgentMiddleware`**: Hooks into `observeRun`, `transformContext`, `beforeToolCall`, `afterToolCall`, and `afterTurn` (sorted ascending by `order()`). Use `ContextContributor` for per-turn dynamic facts.
- **`DefaultToolOutputProjector`**: Applies UTF-8-safe head+tail truncation at 64 KiB / 2,000 lines (respecting `prunable = false`).

## Tree Sessions & 3-Tier Progressive Compaction

Sessions are append-only trees keyed by `SessionKey(tenantId, userId, sessionId)` with zero-copy `session.branch(entryId)` and optimistic CAS (`SessionConflictException` / `A0409`). Context growth is controlled in 3 tiers:
1. **Tier 1 (`ObservationPruner`)**: Request-local preview masking of older large tool outputs without mutating history.
2. **Tier 2 (`ContextManager` + `CompactionPlanner`)**: Token-driven atomic-turn compaction into a durable `COMPACTION` entry using `DeterministicSummaryGenerator` (zero-cost default) or `ModelSummaryGenerator`, calibrated via provider `UsageAnchor`.
3. **Tier 3 (`ContextOverflowClassifier`)**: Automatic bounded emergency compaction retry on provider context-length errors (`C0212` / `A0413`).
