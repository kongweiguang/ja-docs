---
title: 模块矩阵与依赖基线
description: Ja 0.3.3 全部 14 个 Reactor 工程（12 个库模块）的 ArtifactId、根包名、托管依赖版本、Jackson 2 选型说明与 Maven Enforcer 边界规则。
---

<!-- @author kongweiguang -->

Ja 0.3.3 的根 Maven Reactor 包含 **14 个工程**（`ja-parent` + `ja-bom` + **12 个库模块**），统一使用 `io.github.kongweiguang` GroupId 发布。

## 1. 导入 `ja-bom`

`ja-bom` **只管理 Ja 自身模块版本**，不会覆盖你的 Spring Boot 或 Jackson BOM：

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>io.github.kongweiguang</groupId>
      <artifactId>ja-bom</artifactId>
      <version>0.3.3</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

## 2. 全量模块矩阵（14 工程 / 12 库模块）

| 分组 | ArtifactId | 根包名 | 职责定位 |
| --- | --- | --- | --- |
| POM | `ja-parent` | — | 父工程（Checkstyle / SpotBugs / Enforcer / Javadoc / 发布门禁） |
| POM | `ja-bom` | — | 独立 Bill of Materials（仅管理 Ja 构件版本） |
| 核心 | `ja-ai` | `io.github.kongweiguang.ja.ai` | 4 种原生线协议 + Mock、`ModelEventSink`、`OkHttpTransportOptions`、`RetryDecision`、多模态 |
| 核心 | `ja-agent-core` | `io.github.kongweiguang.ja.agent` | `Ja`、`AgentRuntime`、`drain()`、`RunEngine`、`AgentStore` 5 端口、`ToolOrigin`、HITL、结构化输出、子任务、压缩 |
| 扩展 | `ja-agent-store-jdbc` | `io.github.kongweiguang.ja.agent.store.jdbc` | `ja_schema_version` + 10 表、`JdbcAgentSchema.ddlScript(JdbcDialect)`（PG16 / MySQL 8.4 / H2） |
| 扩展 | `ja-agent-mcp` | `io.github.kongweiguang.ja.agent.mcp` | Streamable HTTP / stdio、`McpEndpointPolicy`、`DispatchState`、会话 LRU+TTL、`onSnapshotChanged` |
| 扩展 | `ja-agent-skills` | `io.github.kongweiguang.ja.agent.skills` | 懒加载 `SKILL.md`、`SkillScope`、`SkillsExtension.scoped(...)`、`onSnapshotChanged` |
| 扩展 | `ja-agent-skills-jdbc` | `io.github.kongweiguang.ja.agent.skills.jdbc` | `ja_schema_version` + `ja_skill`、`JdbcSkillSchema.ddlScript(Dialect)`、`JdbcSkillWriter` |
| 扩展 | `ja-agent-workspace` | `io.github.kongweiguang.ja.agent.workspace` | 纯 JDK `Workspace` SPI、`maxScannedEntries=10_000`、`WorkspaceExtension` |
| 扩展 | `ja-agent-sandbox-docker` | `io.github.kongweiguang.ja.agent.sandbox.docker` | Docker CLI 沙箱、`DockerSecurityPolicy`、引用计数容器复用、`OUTCOME_UNKNOWN` |
| 扩展 | `ja-agent-observability` | `io.github.kongweiguang.ja.agent.observability` | **37 项**低基数指标、7 项 Observation、`OtelExecutionTraceBridge` |
| Starter | `ja-agent-spring-boot-starter` | `io.github.kongweiguang.ja.agent.spring` | Spring Boot 3.5 自动装配、JDBC 存储、`ModelRouteResolver`、`JaAgentHealthIndicator`、`AgentSseBridge` |
| Starter | `ja-agent-solon-starter` | `io.github.kongweiguang.ja.agent.solon` | Solon 4.1 SPI 自动装配、`ModelRouteResolver`、`solon-web-sse` `AgentSseBridge` |
| 测试 | `ja-agent-testkit` | `io.github.kongweiguang.ja.agent.testkit` | `test` scope 确定性测试 DSL、`ManualClock`、`FaultInjectingStore`、`StoreContract` |

## 3. 依赖基线与编译/日志要求

- **Java 21**（`--release 21` + **`-parameters`**，无需 `--enable-preview`；开启方法说明见 [快速开始](/guide/quickstart#前置要求)）
- **OkHttp `4.12.0`** · **Jackson `2.19.4`** · **NetworkNT JSON Schema `1.5.9`** · **SLF4J `2.0.17`** · **Spring Boot `3.5.14`** · **Solon `4.1.1`** · **OpenTelemetry API `1.48.0`**（可选） · **JUnit `5.12.2`**
- **日志绑定**：核心库只依赖 `slf4j-api`，请在应用侧引入 `logback-classic` 等实现。
- **Maven Enforcer 强制禁止**：`tools.jackson.core:*`、`com.openai:*`、`com.anthropic:*`。

## 4. 为什么锁定 Jackson 2.19.4 且禁止 Jackson 3 与厂商 AI SDK？

新手常问：“现在已经有 Jackson 3 了，为什么 Ja 还用 Jackson 2？”原因有三点：

1. **主流宿主生态兼容性**：Ja 的 Starter 面向当前企业生产最主流的 **Spring Boot `3.5.14`** 与 **Solon `4.1.1`**，JSON Schema 校验采用 **NetworkNT `1.5.9`**，这套生态全部基于 Jackson 2（`com.fasterxml.jackson.*`）。如果核心框架强上 Jackson 3（包名已改为 `tools.jackson.*`），业务工程会出现两套 Jackson 共存，自定义模块与序列化配置无法互通。
2. **领域层已彻底隔离，演进成本极低**：Ja 在 `ja-ai` 中通过 **`JsonCodec`** 端口和自研不可变 **`JsonValue` / `JsonObject`** AST 将 Jackson 封装在内部实现里，公共 API 零泄漏 `JsonNode` 或 `ObjectMapper`。未来生态成熟时，既可平滑升级到 Jackson `2.21.x` LTS，也可在不破坏公共契约的前提下新增 Jackson 3 适配器。
3. **防止传递依赖暗中污染**：Maven Enforcer 显式禁止 `tools.jackson.core:*`、`com.openai:*` 和 `com.anthropic:*`，确保依赖树干净、轻量化且不被单一厂商 SDK 锁定。
