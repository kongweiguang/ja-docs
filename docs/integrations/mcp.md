<!-- @author kongweiguang -->

# MCP（Model Context Protocol）

如果已有外部 MCP 服务（例如文档检索、工单系统、内部网关），不需要再把它的接口重写一遍 Java `@JaTool`。引入 `ja-agent-mcp` 后，就能通过 Streamable HTTP 把远端工具挂到 Agent 里。

## 1. 添加依赖

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-mcp</artifactId>
  <version>0.3.1</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-mcp:0.3.1")
}
```

:::

## 2. 挂载 MCP 服务

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.mcp.application.McpExtension;
import io.github.kongweiguang.ja.mcp.domain.McpServerConfig;
import java.net.URI;

McpServerConfig docs = new McpServerConfig(
        "docs",
        URI.create("https://mcp.example.com/mcp"));

try (McpExtension mcp = new McpExtension(docs);
     AgentRuntime runtime = Ja.agent()
             .model(model)
             .extension(mcp)
             .build()) {
    // 首次使用时自动懒发现远端工具
    var result = runtime.openSession()
            .prompt("查一下我们内部的发布规范。")
            .result().toCompletableFuture().join();
    System.out.println(result.finalMessage().text());
}
```

`McpServerConfig(id, endpoint)` 默认使用 **30 秒**单次传输超时，并且**默认要求审批**（把远端外部工具当作高风险能力处理）。需要传鉴权 Header、前缀或调整审批标志时使用完整构造器；Header 里的 token 请从 Secret Manager 读取，不要写进源码或日志。

在 Spring Boot / Solon 中，把 `McpExtension` 注册为 `@Bean` 即可自动参与装配。

## 懒发现与故障隔离

- 工具目录在首次使用时懒加载，也可调用 `refresh()` 主动刷新快照。
- 每个 MCP server 有独立的客户端和健康状态；**某一个服务连不上或发现失败，不会拖垮其他正常服务。**
- 远端工具调用同样经过 Ja 的 Schema 校验、`ToolGuardrail` 和审批检查。

::: warning 端点信任边界
只接入管理员审核过的 MCP endpoint，做好出口访问控制、TLS 校验和超时限制。远端返回的工具描述和内容一律视为不可信外部输入。
:::

[Skills 懒加载](/integrations/skills) · [工具与安全守卫](/core/tools-and-guardrails)
