<!-- @author kongweiguang -->

# Changelog

## v0.3.0 — General availability

Ja 0.3.0 publishes eight Java 21 modules for a pure Java Agent runtime and optional backend integrations.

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
- Added Streamable HTTP MCP, lazy `SKILL.md` loading, Micrometer / Observation, Spring Boot and Solon (`ja-agent-solon-starter`) auto-configuration, and reconnectable SSE.
- Added JDBC schema support and verification for PostgreSQL 16, MySQL 8.4, and H2.

See [module coordinates](/en/reference/modules-and-deps) and the [production guide](/en/reference/production-guide).
