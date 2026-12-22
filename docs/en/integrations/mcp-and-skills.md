<!-- @author kongweiguang -->

# MCP & Skills (Filesystem / JDBC)

## MCP Extension (`ja-agent-mcp`)

`McpExtension` connects Ja to remote MCP servers over Streamable HTTP (`2025-03-26`) with lazy concurrent discovery, per-server fault isolation, `notifications/tools/list_changed` coalesced refresh (`50ms`), per-tenant/credential `Mcp-Session-Id` scoping, W3C trace header injection, and `McpPromptClient` / `McpResourceClient` support. Remote tools default to `requiresApproval = true` and `ReplayPolicy.NEVER`. A low-level `StdioMcpTransport` SPI is also included.

```java
McpServerConfig docs = new McpServerConfig("docs", URI.create("https://mcp.example.com/mcp"));
McpExtension mcp = new McpExtension(docs);
```

## Skills (`ja-agent-skills` & `ja-agent-skills-jdbc`)

Skills inject only a compact `<available_skills>` index (capped at `16,384` chars) and load full `SKILL.md` bodies lazily via the read-only `read_skill` tool (`prunable = false`).

- **Built-in sources**: `FileSystemSkillSource("fs", Path.of("skills"))`, `ClasspathSkillSource`, `InMemorySkillSource`, and read-only `JdbcSkillSource` (`ja-agent-skills-jdbc`, single table `ja_skill`, paired with separate admin `JdbcSkillWriter`).
- **Multi-tenant scoping**: Use `SkillsExtension.scoped(SkillCatalogResolver)` so each turn's `<available_skills>` is injected per `SessionKey` via `ContextContributor` (empty global prompt section) and re-verified on `read_skill` execution.

```java
JdbcSkillSchema.install(dataSource);
JdbcSkillSource source = new JdbcSkillSource(dataSource, SkillScope.forTenant("tenant-acme"));
JdbcSkillWriter writer = new JdbcSkillWriter(dataSource, SkillScope.forTenant("tenant-acme"));
SkillsExtension scoped = SkillsExtension.scoped(key ->
        new SkillCatalog(new JdbcSkillSource(dataSource, SkillScope.forTenant(key.tenantId()))));
```
