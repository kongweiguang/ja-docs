<!-- @author kongweiguang -->

# Modules and dependency baseline

All Ja artifacts use groupId `io.github.kongweiguang` and version `0.3.1`.

| Artifact | Maven coordinate | Purpose |
| --- | --- | --- |
| `ja-ai` | `io.github.kongweiguang:ja-ai:0.3.1` | Model protocols, JSON, messages, attachments, HTTP, and EventStream |
| `ja-agent-core` | `io.github.kongweiguang:ja-agent-core:0.3.1` | Agent runtime, tools, sessions, approval, structured output, and sub-runs |
| `ja-agent-mcp` | `io.github.kongweiguang:ja-agent-mcp:0.3.1` | MCP Streamable HTTP extension |
| `ja-agent-store-jdbc` | `io.github.kongweiguang:ja-agent-store-jdbc:0.3.1` | JDBC session and approval stores |
| `ja-agent-skills` | `io.github.kongweiguang:ja-agent-skills:0.3.1` | Lazy `SKILL.md` catalog |
| `ja-agent-observability` | `io.github.kongweiguang:ja-agent-observability:0.3.1` | Micrometer metrics and Observation middleware |
| `ja-agent-spring-boot-starter` | `io.github.kongweiguang:ja-agent-spring-boot-starter:0.3.1` | Spring Boot auto-configuration and SSE bridge |
| `ja-agent-solon-starter` | `io.github.kongweiguang:ja-agent-solon-starter:0.3.1` | Solon `4.1.1` SPI plugin auto-configuration and optional `solon-web-sse` bridge |

## Parent POM versions

| Dependency or plugin | Version |
| --- | --- |
| Java compiler release | 21 |
| Spring Boot BOM | 3.5.14 |
| Solon / Solon Web SSE | 4.1.1 |
| Jackson BOM | 2.19.4 |
| JUnit BOM | 5.12.2 |
| SLF4J API | 2.0.17 |
| NetworkNT JSON Schema Validator | 1.5.9 |
| H2 | 2.3.232 |
| OkHttp / OkHttp SSE | 4.12.0 |
| Maven Compiler Plugin | 3.13.0 |
| Maven Surefire / Failsafe | 3.5.2 |
| Maven Checkstyle Plugin | 3.6.0 |
| SpotBugs Maven Plugin | 4.8.6.6 |

The Maven Enforcer requires Java 21 or later and bans `tools.jackson.core:*`, `com.openai:*`, and `com.anthropic:*` transitively. The core stays on Jackson 2 and provider-neutral HTTP adapters.

[What is Ja?](/en/guide/what-is-ja) · [Production guide](/en/reference/production-guide)
