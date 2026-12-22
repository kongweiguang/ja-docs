<!-- @author kongweiguang -->

# MCP and Skills

## MCP

`ja-agent-mcp` uses Streamable HTTP and adapts discovered remote tool descriptors to Ja `AgentTool`s. `McpExtension` starts discovery lazily when tools or server statuses are first used. Each server has an independent client and health snapshot, so one failed server does not stop healthy servers.

```java
McpExtension mcp = new McpExtension(
        new McpServerConfig("docs", URI.create("https://mcp.example.com/mcp")));
```

`McpServerConfig(id, endpoint)` defaults to a 30-second operation timeout and requires approval. Use trusted endpoints, TLS, explicit egress policy, and secret-backed headers.

## Skills

`ja-agent-skills` combines `SkillSource`s in a `SkillCatalog`. `SkillsExtension` places visible names and descriptions in the prompt and provides the read-only `read_skill` tool for loading the full Markdown body on demand.

Sources include `FileSystemSkillSource`, `ClasspathSkillSource`, and `InMemorySkillSource`.

```markdown
---
name: incident-triage
description: Steps for investigating a production incident.
---

# Incident triage

Capture the alert, deployment revision, and affected tenant scope before proposing a change.
```

The YAML frontmatter requires `name` and `description`. The parser bounds UTF-8 file size and YAML structure and rejects aliases. Treat filesystem skill directories as controlled application configuration; do not store credentials in skill files.

[Production guide](/en/reference/production-guide) · [Spring Boot](/en/guide/spring-boot)
