<!-- @author kongweiguang -->

# 模块矩阵与依赖基线

Ja 1.0 的根 Maven Reactor 包含 **14 个工程**（`ja-parent` + `ja-bom` + **12 个库模块**），全部以统一的 `io.github.kongweiguang` GroupId 发布，支持按需组合引入。

## 1. 使用 `ja-bom` 统一管理版本

推荐在宿主项目的 `<dependencyManagement>` 中导入 `ja-bom`（纯 POM，仅管理 Ja 自身构件版本，**绝不污染宿主项目的 Spring/Jackson 等第三方依赖管理**）：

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

| 分组 | ArtifactId | 根包名 | 主要依赖 | 职责定位 |
| --- | --- | --- | --- | --- |
| POM | `ja-parent` | — | — | 多模块聚合父 POM（Checkstyle / SpotBugs / Enforcer / Javadoc / 发布门禁） |
| POM | `ja-bom` | — | — | 独立 Bill of Materials，仅管理 Ja 全系列构件版本 |
| 核心 | `ja-ai` | `io.github.kongweiguang.ja.ai` | Jackson 2、OkHttp、SLF4J | 厂商中立模型、消息、多模态、领域 JSON、有界 `EventStream` 与 5 大流式协议适配 |
| 核心 | `ja-agent-core` | `io.github.kongweiguang.ja.agent` | `ja-ai`、NetworkNT、SLF4J | `Ja`、`AgentRuntime`、`AgentSession`、6 阶段 `RunEngine`、`AgentStore` 5 端口、Memory/JSONL、工具/守卫/中间件/HITL/结构化输出/子任务/压缩 |
| 扩展 | `ja-agent-store-jdbc` | `io.github.kongweiguang.ja.agent.store.jdbc` | `ja-agent-core`、`ja-ai`（DB 驱动 `test`） | 10 表事务化 `JdbcAgentStore` 与 `JdbcAgentSchema`（PostgreSQL 16 / MySQL 8.4 / H2） |
| 扩展 | `ja-agent-mcp` | `io.github.kongweiguang.ja.agent.mcp` | `ja-agent-core`、OkHttp | Streamable HTTP MCP 客户端、`McpExtension`、`McpPromptClient`/`McpResourceClient`、`StdioMcpTransport` SPI |
| 扩展 | `ja-agent-skills` | `io.github.kongweiguang.ja.agent.skills` | `ja-agent-core`、Jackson YAML | 懒加载 `SKILL.md` 目录、3 大内置源、`SkillScope` 多租户动态隔离与 `read_skill` |
| 扩展 | `ja-agent-skills-jdbc` | `io.github.kongweiguang.ja.agent.skills.jdbc` | `ja-agent-skills`、JDK `DataSource` | 单表 `ja_skill` 读写分离 `JdbcSkillSource`、`JdbcSkillSchema` 与 `JdbcSkillWriter` |
| 扩展 | `ja-agent-workspace` | `io.github.kongweiguang.ja.agent.workspace` | `ja-agent-core`（纯 JDK） | 最小 3+1 `Workspace` SPI、`LocalWorkspaceProvider`（`SANDBOXED`/`ROOTED`）与 `WorkspaceExtension` |
| 扩展 | `ja-agent-sandbox-docker` | `io.github.kongweiguang.ja.agent.sandbox.docker` | `ja-agent-workspace` | 零重依赖 Docker CLI 沙箱后端（默认 `network=none`、`OUTCOME_UNKNOWN` 映射） |
| 扩展 | `ja-agent-observability` | `io.github.kongweiguang.ja.agent.observability` | `ja-agent-core`、Micrometer（OTel 可选） | 30 项低基数 Micrometer 指标、7 项 Observation 与可选 `OtelExecutionTraceBridge` |
| Starter | `ja-agent-spring-boot-starter` | `io.github.kongweiguang.ja.agent.spring` | `ja-ai`、`ja-agent-core`、Spring Boot 3.5 | 自动装配、`@JaTool` 扫描、SPI Bean 收集、可选观测与可重连 Spring MVC `AgentSseBridge` |
| Starter | `ja-agent-solon-starter` | `io.github.kongweiguang.ja.agent.solon` | `ja-ai`、`ja-agent-core`、Solon 4.1 | Solon SPI 插件自动装配、`Props` 显式绑定、`@JaTool` 扫描与可选 `solon-web-sse` 桥 |
| 测试 | `ja-agent-testkit` | `io.github.kongweiguang.ja.agent.testkit` | `ja-ai`、`ja-agent-core`、JUnit 5 | `test` scope 确定性测试 DSL、Fake 时钟、故障注入与 `StoreContract` |

## 3. 托管依赖版本基线

| 组件 | 基线版本 | 适用范围 |
| --- | --- | --- |
| Java | `21`（`--release 21` + `-parameters`） | 全部模块（无需 `--enable-preview`） |
| OkHttp & OkHttp SSE | `4.12.0` | `ja-ai`、`ja-agent-mcp` |
| Jackson | `2.19.4` | `ja-ai` 及所有依赖 JSON/YAML 的模块 |
| NetworkNT JSON Schema Validator | `1.5.9` | `ja-agent-core`（Draft 2020-12） |
| SLF4J API | `2.0.17` | 全部模块（不绑定具体日志实现） |
| Spring Boot | `3.5.14` | 仅 `ja-agent-spring-boot-starter` |
| Solon | `4.1.1` | 仅 `ja-agent-solon-starter`（`solon-web-sse` 可选） |
| OpenTelemetry API | `1.48.0` | 仅 `ja-agent-observability`（可选依赖） |
| JUnit 5 | `5.12.2` | 测试与 `ja-agent-testkit` |

## 4. Maven Enforcer 强制边界与静态门禁

为保持纯 Java 21 微内核的整洁性，父 POM 的 `maven-enforcer-plugin` 对所有直接和传递依赖强制实施以下禁令：

- **禁止 Jackson 3**：`tools.jackson.core:*`
- **禁止厂商 AI SDK**：`com.openai:*`、`com.anthropic:*`
- **核心零污染**：`ja-ai` 与 `ja-agent-core` 零 Spring、零 Solon、零 JDBC、零 YAML、零 Micrometer 依赖。
- **质量门禁**：全量 `verify` 强制执行 **Checkstyle**（0 违规）、**SpotBugs**（0 缺陷）、**Enforcer**、全量单元测试及真实 **PostgreSQL 16 / MySQL 8.4** CI 集成测试。
