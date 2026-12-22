<!-- @author kongweiguang -->

# Extensions Overview & Custom Extension SPI

Ja keeps `ja-agent-core` dependency-minimal and packages all optional integrations under `extensions/` (each with root package `io.github.kongweiguang.ja.agent.<ext>`):

| Extension Module | Purpose | Guide |
| --- | --- | --- |
| `ja-agent-store-jdbc` | 10-table transactional JDBC `AgentStore` (PostgreSQL 16 / MySQL 8.4 / H2) | [JDBC Store](/en/integrations/jdbc-store) |
| `ja-agent-mcp` | Streamable HTTP MCP client, lazy discovery, fault isolation & `StdioMcpTransport` SPI | [MCP & Skills](/en/integrations/mcp-and-skills) |
| `ja-agent-skills` | Lazy `SKILL.md` catalog, multi-source priority & `SkillsExtension.scoped(...)` | [MCP & Skills](/en/integrations/mcp-and-skills) |
| `ja-agent-skills-jdbc` | Single-table `ja_skill` read-only `JdbcSkillSource` & admin `JdbcSkillWriter` | [MCP & Skills](/en/integrations/mcp-and-skills) |
| `ja-agent-workspace` | Pure-JDK `Workspace` SPI, `LocalWorkspaceProvider` (`SANDBOXED`/`ROOTED`) & 5 tools | [Workspace & Docker](/en/integrations/workspace-and-sandbox) |
| `ja-agent-sandbox-docker` | Zero-heavy-dependency Docker CLI sandbox (`network=none` default) | [Workspace & Docker](/en/integrations/workspace-and-sandbox) |
| `ja-agent-observability` | 30 low-cardinality Micrometer metrics, 7 Observations & OTel W3C trace bridge | [Observability](/en/integrations/observability) |

## Building a Custom `AgentExtension`

Implement `AgentExtension` (`name()`, `ownership()` = `OWNED`/`BORROWED`, `snapshot()`, `close()`) to bundle `AgentTool`s, `PromptSection`s, and dynamic `ContextContributor`s into an atomic versioned `ExtensionSnapshot`, then register via `.extension(ext)` or as a Spring/Solon `@Bean`.
