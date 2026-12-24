---
title: 模块矩阵与依赖基线
description: Ja 1.0 全部 14 个 Reactor 工程（12 个库模块）的 ArtifactId、根包名、托管依赖版本与 Maven Enforcer 边界规则。
---

<!-- @author kongweiguang -->

Ja 1.0 的根 Maven Reactor 包含 **14 个工程**（`ja-parent` + `ja-bom` + **12 个库模块**），统一使用 `io.github.kongweiguang` GroupId 发布。

## 1. 导入 `ja-bom`

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>io.github.kongweiguang</groupId>
      <artifactId>ja-bom</artifactId>
      <version>1.0.0</version>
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
| 核心 | `ja-ai` | `io.github.kongweiguang.ja.ai` | 5 大原生流式协议、`ModelEventSink`、`OkHttpTransportOptions`、`RetryDecision`、多模态 |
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

## 3. 依赖基线与 Enforcer 禁令

- **Java 21**（`--release 21` + `-parameters`，无需 `--enable-preview`）
- **OkHttp `4.12.0`** · **Jackson `2.19.4`** · **NetworkNT JSON Schema `1.5.9`** · **SLF4J `2.0.17`** · **Spring Boot `3.5.14`** · **Solon `4.1.1`** · **OpenTelemetry API `1.48.0`**（可选） · **JUnit `5.12.2`**
- **Maven Enforcer 强制禁止**：`tools.jackson.core:*`、`com.openai:*`、`com.anthropic:*`
