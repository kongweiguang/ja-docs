<!-- @author kongweiguang -->

# 扩展体系与自定义扩展开发

Ja 坚持**“微内核 + 可插拔边缘扩展”**的架构原则：`ja-agent-core` 不强绑数据库、MCP、YAML、Docker、Micrometer 或任何 Web 框架，所有生产周边能力都封装在 `extensions/` 下的 **7 个独立模块**中，业务按需引入，零冗余传递依赖。

## 1. 官方 7 大扩展模块总览

| 模块（ArtifactId） | 根包名 | 依赖边界 | 核心能力与适用场景 | 详细文档 |
| --- | --- | --- | --- | --- |
| `ja-agent-store-jdbc` | `ja.agent.store.jdbc` | `ja-agent-core`、`ja-ai`（DB 驱动由业务提供） | 10 表事务化 `JdbcAgentStore`，支持 PostgreSQL 16 / MySQL 8.4 / H2 多租户持久会话、工具账本与崩溃恢复 | [JDBC 持久化](/integrations/jdbc-store) |
| `ja-agent-mcp` | `ja.agent.mcp` | `ja-agent-core`、OkHttp | Streamable HTTP MCP 客户端、懒发现、`list_changed` 自动刷新、故障隔离与 `StdioMcpTransport` SPI | [MCP 扩展](/integrations/mcp) |
| `ja-agent-skills` | `ja.agent.skills` | `ja-agent-core`、Jackson YAML | 渐进式懒加载 `SKILL.md` 目录、多源优先级合并、`SkillScope` 多租户动态隔离与 `read_skill` 工具 | [Skills 目录与 JDBC 技能库](/integrations/skills) |
| `ja-agent-skills-jdbc` | `ja.agent.skills.jdbc` | `ja-agent-skills`、JDK `DataSource` | 单表 `ja_skill` 的只读 `JdbcSkillSource` 与管理端 `JdbcSkillWriter`（独立于 `ja-agent-store-jdbc`） | [Skills 目录与 JDBC 技能库](/integrations/skills#jdbc-技能库ja-agent-skills-jdbc) |
| `ja-agent-workspace` | `ja.agent.workspace` | `ja-agent-core`（**纯 JDK**） | 最小 3+1 `Workspace` SPI、SHA-256 会话隔离的 `LocalWorkspaceProvider` 与 5 个标准文件/命令工具 | [本地工作区](/integrations/workspace) |
| `ja-agent-sandbox-docker` | `ja.agent.sandbox.docker` | `ja-agent-workspace`（**零重依赖 Docker SDK**） | Docker CLI 驱动的容器沙箱，默认 `network=none`、资源限额与断连转 `OUTCOME_UNKNOWN` | [Docker 容器沙箱](/integrations/docker-sandbox) |
| `ja-agent-observability` | `ja.agent.observability` | `ja-agent-core`、Micrometer（OTel 可选） | 30 项低基数 Micrometer 指标、7 项 Observation（含 `gen_ai.*` 语义约定）与 W3C Trace 桥接 | [可观测性与追踪](/integrations/observability) |

### 按场景组合推荐

- **轻量单机 / 本地工具**：`ja-agent-core`（内置 `JsonlAgentStore`） + `ja-agent-skills` + `ja-agent-workspace`。
- **企业多副本 Web 服务**：`ja-agent-spring-boot-starter`（或 `ja-agent-solon-starter`） + `ja-agent-store-jdbc` + `ja-agent-observability` + 按需 `ja-agent-mcp` / `ja-agent-skills-jdbc`。
- **代码生成与脚本执行 Agent**：在上述基础上叠加 `ja-agent-sandbox-docker`，把文件读写与命令执行完全收进禁网隔离容器。

## 2. 理解 `AgentExtension` 扩展协议

当你有一组**需要成套挂载并随运行时统一管理的工具、静态提示词片段与动态上下文贡献者**时（例如一个内部工单系统接入包、RAG 检索扩展或租户技能包），可以通过实现 **`AgentExtension`** 将它们封装成一个可复用模块：

```java
package io.github.kongweiguang.ja.agent.extension;

public interface AgentExtension extends AutoCloseable {
    /** 扩展唯一标识（同一 Runtime 内不可重复） */
    String name();

    /** 资源所有权：OWNED 表示随 AgentRuntime.close() 自动关闭；BORROWED（默认）由调用方管理 */
    default ResourceOwnership ownership() {
        return ResourceOwnership.BORROWED;
    }

    /** 返回当前不可变能力快照（包含版本号、工具列表、静态提示词片段、动态上下文贡献者） */
    ExtensionSnapshot snapshot();

    @Override
    default void close() {}
}
```

### `ExtensionSnapshot` 与 `ResourceOwnership`

- **`ExtensionSnapshot(extensionId, version, tools, promptSections, contextContributors)`**：不可变快照。运行时通过 `ExtensionRegistry` 聚合所有扩展的工具、提示词片段和上下文贡献者；当底层目录发生变化（例如 MCP 收到 `tools/list_changed` 或 Skills 执行 `reload()`）时，扩展递增 `version` 并发布新快照，下一轮推理即生效，全程无锁撕裂风险。
- **`ResourceOwnership`（`OWNED` vs `BORROWED`）**：明确划分资源释放责任：
  - 若扩展由运行时独占创建（如 `new McpExtension(config)`），标记 `OWNED`，`AgentRuntime.close()` 时会自动关闭；
  - 若底层客户端或 `WorkspaceProvider` 由外部连接池或 Spring/Solon 容器独立托管，标记 `BORROWED`，运行时关闭时不会误关共享资源。

## 3. 手把手编写一个自定义 `AgentExtension`

下面示例把一套企业知识库检索能力封装成独立扩展，同时提供静态使用说明、按租户动态注入的权限提醒以及 `search_kb` 检索工具：

```java
import io.github.kongweiguang.ja.agent.context.PromptSection;
import io.github.kongweiguang.ja.agent.extension.AgentExtension;
import io.github.kongweiguang.ja.agent.extension.ExtensionSnapshot;
import io.github.kongweiguang.ja.agent.extension.ResourceOwnership;
import io.github.kongweiguang.ja.agent.middleware.ContextContribution;
import io.github.kongweiguang.ja.agent.middleware.ContextContributor;
import io.github.kongweiguang.ja.agent.tool.AgentTool;
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import io.github.kongweiguang.ja.agent.tool.ToolFlags;
import io.github.kongweiguang.ja.agent.tool.ToolResult;
import io.github.kongweiguang.ja.agent.tool.Tools;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import java.util.List;
import java.util.concurrent.CompletableFuture;

public final class KnowledgeBaseExtension implements AgentExtension {

    private final ExtensionSnapshot snapshot;

    public KnowledgeBaseExtension(KnowledgeClient kbClient) {
        AgentTool searchTool = Tools.define(
                "search_kb",
                "在当前租户的企业知识库中检索文档片段",
                JsonObject.builder()
                        .put("type", "object")
                        .put("properties", JsonObject.builder()
                                .put("query", JsonObject.builder()
                                        .put("type", "string")
                                        .put("description", "检索关键词")
                                        .build())
                                .build())
                        .put("required", List.of("query"))
                        .put("additionalProperties", false)
                        .build(),
                ToolFlags.builder()
                        .readOnly(true)
                        .concurrencySafe(true)
                        .replayPolicy(ReplayPolicy.SAFE)
                        .build(),
                (ctx, args, cancel, updates) -> {
                    String tenantId = ctx.sessionKey().tenantId();
                    String query = args.getString("query").orElse("");
                    String hit = kbClient.search(tenantId, query);
                    return CompletableFuture.completedFuture(ToolResult.text(hit));
                });

        PromptSection guide = new PromptSection(
                "acme.kb.guide",
                120, // order 越小排在系统提示词越前面
                "回答公司内部流程或产品规格问题前，请优先调用 search_kb 核实，不要凭记忆猜测。");

        ContextContributor tenantHint = (turnCtx, cancel) -> CompletableFuture.completedFuture(List.of(
                new ContextContribution(
                        "acme.kb.scope",
                        "当前知识库检索范围已锁定为租户：" + turnCtx.sessionKey().tenantId(),
                        80,
                        256,
                        "turn")));

        this.snapshot = new ExtensionSnapshot(
                name(), 1L, List.of(searchTool), List.of(guide), List.of(tenantHint));
    }

    @Override
    public String name() {
        return "acme.kb";
    }

    @Override
    public ResourceOwnership ownership() {
        return ResourceOwnership.BORROWED;
    }

    @Override
    public ExtensionSnapshot snapshot() {
        return snapshot;
    }
}
```

### 挂载自定义扩展

::: code-group

```java [纯 Java]
AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(new KnowledgeBaseExtension(kbClient))
        .build();
```

```java [Spring Boot / Solon]
@Bean
public AgentExtension knowledgeBaseExtension(KnowledgeClient kbClient) {
    return new KnowledgeBaseExtension(kbClient);
}
// Starter 会自动收集所有 AgentExtension Bean 并注入 AgentRuntime！
```

:::
