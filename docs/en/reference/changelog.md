<!-- @author kongweiguang -->

# Changelog

## v0.3.1 — Solon Starter and AI Skill

Ja 0.3.1 adds the Solon Starter module (bringing the published Maven Central library count to eight), ships an official AI coding agent skill, and rewrites key onboarding and core docs with runnable examples.

### Added and improved

- Added `ja-agent-solon-starter`: Solon `4.1.1` SPI plugin auto-configuration, explicit `ja.agent.*` `Props` binding, `@JaTool` bean scanning with singleton proxy fallback, optional Micrometer observability, and an optional reconnectable `solon-web-sse` `AgentSseBridge`.
- Added the `ja-agent` AI Skill (`SKILL.md`) and [AI Skill guide](/en/guide/ai-skill) so AI coding assistants generate accurate Ja code.
- Rewrote quickstart, starter, and core documentation with approachable, runnable examples.
- Fixed API snippet inaccuracies in READMEs and docs (e.g. `batch.approvals()`, `NATIVE_JSON_SCHEMA`).

## v0.3.0 — General availability

Ja 0.3.0 publishes seven initial Java 21 modules for a pure Java Agent runtime and optional backend integrations.

### Runtime and sessions

- Added Pi-inspired inner and outer loops with separate steering and follow-up queues.
- Added append-only Tree Sessions, branching, context compaction, operation-key idempotency, and CAS conflict handling.
- Added multi-tenant JDBC session and approval stores, execution leases, and persisted binary attachments.

### Guardrails and output

- Added `ToolGuardrail`, middleware, bounded tool-output projection, and two-phase tool preflight.
- Added HITL approval suspension, frozen batches, expiry, concurrent claims, and resumption of the same run.
- Added JSON Schema `OutputContract<T>`, automatic strategy selection, and bounded self-correction.
- Added image/document attachment budgets, MIME and magic-byte checks, and bounded sub-run depth and concurrency.

### Providers and integrations

- Added OpenAI Completions, OpenAI Responses, Anthropic Messages, and Mock providers.
- Added Streamable HTTP MCP, lazy `SKILL.md` loading, Micrometer / Observation, Spring Boot auto-configuration, and reconnectable SSE.
- Added JDBC schema support and verification for PostgreSQL 16, MySQL 8.4, and H2.

See [module coordinates](/en/reference/modules-and-deps) and the [production guide](/en/reference/production-guide).
