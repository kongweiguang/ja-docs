---
title: Modules & Dependencies
description: Complete matrix of all 14 Maven reactor projects (12 library modules), root packages, managed dependency versions, Jackson 2 rationale, and Maven Enforcer rules.
---

<!-- @author kongweiguang -->

The root Maven Reactor of Ja 0.3.4 contains **14 projects** (`ja-parent` + `ja-bom` + **12 library modules**), all published under groupId `io.github.kongweiguang`.

## 1. Import `ja-bom`

`ja-bom` manages **only Ja module versions**—it will never override your Spring Boot or Jackson BOM:

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>io.github.kongweiguang</groupId>
      <artifactId>ja-bom</artifactId>
      <version>0.3.4</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

## 2. Complete Module Matrix (14 Projects / 12 Library Modules)

| Group | ArtifactId | Root Package | Responsibility |
| --- | --- | --- | --- |
| POM | `ja-parent` | — | Parent POM (Checkstyle / SpotBugs / Enforcer / Javadoc / release gates) |
| POM | `ja-bom` | — | Standalone Bill of Materials (manages Ja artifacts only) |
| Core | `ja-ai` | `io.github.kongweiguang.ja.ai` | 4 native wire protocols + Mock, `ModelEventSink`, `OkHttpTransportOptions`, `RetryDecision`, multimodal |
| Core | `ja-agent-core` | `io.github.kongweiguang.ja.agent` | `Ja`, `AgentRuntime`, `drain()`, `RunEngine`, 5-port `AgentStore`, `ToolOrigin`, HITL, structured output, sub-runs, compaction |
| Extension | `ja-agent-store-jdbc` | `io.github.kongweiguang.ja.agent.store.jdbc` | `ja_schema_version` + 10 tables, `JdbcAgentSchema.ddlScript(JdbcDialect)` (PG16 / MySQL 8.4 / H2) |
| Extension | `ja-agent-mcp` | `io.github.kongweiguang.ja.agent.mcp` | Streamable HTTP / stdio, `McpEndpointPolicy`, `DispatchState`, LRU+TTL sessions, `onSnapshotChanged` |
| Extension | `ja-agent-skills` | `io.github.kongweiguang.ja.agent.skills` | Lazy `SKILL.md`, `SkillScope`, `SkillsExtension.scoped(...)`, `onSnapshotChanged` |
| Extension | `ja-agent-skills-jdbc` | `io.github.kongweiguang.ja.agent.skills.jdbc` | `ja_schema_version` + `ja_skill`, `JdbcSkillSchema.ddlScript(Dialect)`, `JdbcSkillWriter` |
| Extension | `ja-agent-workspace` | `io.github.kongweiguang.ja.agent.workspace` | Pure-JDK `Workspace` SPI, `maxScannedEntries=10_000`, `WorkspaceExtension` |
| Extension | `ja-agent-sandbox-docker` | `io.github.kongweiguang.ja.agent.sandbox.docker` | Docker CLI sandbox, `DockerSecurityPolicy`, ref-counted container reuse, `OUTCOME_UNKNOWN` |
| Extension | `ja-agent-observability` | `io.github.kongweiguang.ja.agent.observability` | **37** low-cardinality metrics, 7 Observations, `OtelExecutionTraceBridge` |
| Starter | `ja-agent-spring-boot-starter` | `io.github.kongweiguang.ja.agent.spring` | Spring Boot 3.5 auto-config, JDBC store, `ModelRouteResolver`, `JaAgentHealthIndicator`, `AgentSseBridge` |
| Starter | `ja-agent-solon-starter` | `io.github.kongweiguang.ja.agent.solon` | Solon 4.1 SPI auto-config, `ModelRouteResolver`, `solon-web-sse` `AgentSseBridge` |
| Test | `ja-agent-testkit` | `io.github.kongweiguang.ja.agent.testkit` | `test`-scope deterministic DSL, `ManualClock`, `FaultInjectingStore`, `StoreContract` |

## 3. Dependency Baseline, Compiler & Logging Requirements

- **Java 21** (`--release 21` + **`-parameters`**, no `--enable-preview`; setup guide in [Quickstart](/en/guide/quickstart#prerequisites))
- **OkHttp `4.12.0`** · **Jackson `2.19.4`** · **NetworkNT JSON Schema `1.5.9`** · **SLF4J `2.0.17`** · **Spring Boot `3.5.14`** · **Solon `4.1.1`** · **OpenTelemetry API `1.48.0`** (optional) · **JUnit `5.12.2`**
- **Logging binding**: core libraries depend only on `slf4j-api`; supply `logback-classic` (or equivalent) in your application.
- **Maven Enforcer bans**: `tools.jackson.core:*`, `com.openai:*`, `com.anthropic:*`.

## 4. Why Pin Jackson 2.19.4 and Ban Jackson 3 & Vendor AI SDKs?

Beginners often ask: "Jackson 3 is out—why does Ja still use Jackson 2?" There are three reasons:

1. **Mainstream host ecosystem alignment**: Ja starters target **Spring Boot `3.5.14`** and **Solon `4.1.1`**, and schema validation uses **NetworkNT `1.5.9`**—all running on Jackson 2 (`com.fasterxml.jackson.*`). Pulling Jackson 3 (`tools.jackson.*`) into the core would create dual-Jackson classpaths where custom modules and serializers cannot interoperate.
2. **Clean domain isolation, low upgrade cost**: `ja-ai` encapsulates Jackson behind the **`JsonCodec`** port and an immutable **`JsonValue` / `JsonObject`** AST, leaking zero `JsonNode` or `ObjectMapper` types into public APIs. Upgrading to Jackson `2.21.x` LTS—or adding a Jackson 3 adapter once the ecosystem matures—won't break public contracts.
3. **Transitive dependency hygiene**: Maven Enforcer bans `tools.jackson.core:*`, `com.openai:*`, and `com.anthropic:*` so third-party libraries cannot silently introduce conflicting runtimes or vendor SDK lock-in.
