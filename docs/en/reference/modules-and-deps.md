<!-- @author kongweiguang -->

# Modules & Dependency Baseline

Import `io.github.kongweiguang:ja-bom:1.0.0` (`<type>pom</type>`, `<scope>import</scope>`) to manage all 12 Ja library modules without polluting host BOMs.

| Module | Root Package | Responsibility |
| --- | --- | --- |
| `ja-ai` | `io.github.kongweiguang.ja.ai` | Provider-neutral models, multimodal, JSON, backpressured `EventStream`, 5 streaming adapters |
| `ja-agent-core` | `io.github.kongweiguang.ja.agent` | `Ja`, `AgentRuntime`, `AgentSession`, 6-phase `RunEngine`, 5-port `AgentStore`, Memory/JSONL, tools/guardrails/HITL/output/subruns/compaction |
| `ja-agent-store-jdbc` | `io.github.kongweiguang.ja.agent.store.jdbc` | 10-table JDBC `AgentStore` (PostgreSQL 16 / MySQL 8.4 / H2) |
| `ja-agent-mcp` | `io.github.kongweiguang.ja.agent.mcp` | Streamable HTTP MCP client, `McpExtension`, `StdioMcpTransport` SPI |
| `ja-agent-skills` | `io.github.kongweiguang.ja.agent.skills` | Lazy `SKILL.md` catalog, multi-tenant `SkillScope`, `SkillsExtension` |
| `ja-agent-skills-jdbc` | `io.github.kongweiguang.ja.agent.skills.jdbc` | Single-table `ja_skill` `JdbcSkillSource` & admin `JdbcSkillWriter` |
| `ja-agent-workspace` | `io.github.kongweiguang.ja.agent.workspace` | Pure-JDK `Workspace` SPI, `LocalWorkspaceProvider`, `WorkspaceExtension` |
| `ja-agent-sandbox-docker` | `io.github.kongweiguang.ja.agent.sandbox.docker` | CLI-backed Docker sandbox (`network=none` default, `OUTCOME_UNKNOWN` mapping) |
| `ja-agent-observability` | `io.github.kongweiguang.ja.agent.observability` | 30 Micrometer metrics, 7 Observations, optional `OtelExecutionTraceBridge` |
| `ja-agent-spring-boot-starter` | `io.github.kongweiguang.ja.agent.spring` | Spring Boot `3.5.14` auto-config, `@JaTool` scan, reconnectable `AgentSseBridge` |
| `ja-agent-solon-starter` | `io.github.kongweiguang.ja.agent.solon` | Solon `4.1.1` SPI plugin auto-config, `Props` binding, `solon-web-sse` bridge |
| `ja-agent-testkit` | `io.github.kongweiguang.ja.agent.testkit` | `test`-scope deterministic scenarios, `ManualClock`, `FaultInjectingStore`, `StoreContract` |

Baseline dependencies: JDK `21`, OkHttp `4.12.0`, Jackson `2.19.4`, NetworkNT `1.5.9`, SLF4J `2.0.17`, Spring Boot `3.5.14`, Solon `4.1.1`, OpenTelemetry API `1.48.0`. Maven Enforcer bans `tools.jackson.core:*`, `com.openai:*`, and `com.anthropic:*`.
