<!-- @author kongweiguang -->

# MCP 扩展（`ja-agent-mcp`）

**Model Context Protocol（MCP）** 正在成为连接外部数据源、SaaS 服务与跨语言工具的标准协议。`ja-agent-mcp` 为 Ja 提供了轻量、生产级的 **Streamable HTTP MCP 客户端**（协议版本 `2025-03-26`）、**`McpExtension` 运行时扩展**以及底层的 **`StdioMcpTransport` SPI**。

核心亮点：
- **懒发现与不阻塞启动**：构造 `McpExtension` 时不发任何网络请求，首次取快照或显式 `start()` 时才通过虚拟线程并发发现各 MCP 服务；
- **单服务故障隔离**：某个远端 MCP 服务宕机或超时，只会将其自身标记为不可用（`McpServerStatus`），绝不拖垮整个 `AgentRuntime` 或其他健康的 MCP 服务；
- **动态工具刷新合并**：自动监听 `notifications/tools/list_changed`，通过 `refreshCoalesceDelay`（默认 `50ms`）合并短时间内的变更风暴；
- **按租户与凭据隔离远端会话**：自动按 `(serverId, tenantId, [userId], sha256(credentialHeaders))` 隔离远端 `Mcp-Session-Id` 并透传 W3C Trace Context。

## 1. 引入依赖

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-mcp</artifactId>
  <version>1.0.0</version>
</dependency>
```

## 2. 快速接入 Streamable HTTP MCP 服务

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.mcp.McpCredentialResolver;
import io.github.kongweiguang.ja.agent.mcp.McpExtension;
import io.github.kongweiguang.ja.agent.mcp.McpServerConfig;
import io.github.kongweiguang.ja.agent.mcp.McpServerStatus;
import io.github.kongweiguang.ja.agent.trace.ExecutionTraceBridge;
import java.net.URI;
import java.time.Duration;
import java.util.List;
import java.util.Map;

// 1. 定义多个 MCP 服务配置
McpServerConfig docsServer = new McpServerConfig(
        "docs",                                       // serverId（唯一标识）
        URI.create("https://mcp.example.com/docs"),   // Streamable HTTP 端点
        Map.of("X-Client", "ja-agent"),               // 静态请求头
        Duration.ofSeconds(30),                       // 单次请求超时
        false,                                        // 是否默认需要人工审批（注意：默认值为 true！）
        "docs",                                       // 可选工具名前缀（null 则默认 mcp_<serverId>_<tool>）
        false                                         // 是否把 userId 也纳入远端 Mcp-Session-Id 隔离维度
);

McpServerConfig billingServer = new McpServerConfig(
        "billing",
        URI.create("https://mcp.example.com/billing")); // 简写构造：超时 30s、默认 requiresApproval=true

// 2. 动态按租户注入鉴权头（动态头大小写不敏感地覆盖静态头）
McpCredentialResolver credentialResolver = ctx -> {
    String tenantToken = tokenService.getMcpToken(ctx.serverId(), ctx.sessionKey().tenantId());
    return Map.of("Authorization", "Bearer " + tenantToken);
};

// 3. 创建 McpExtension 并挂载到 AgentRuntime（OWNED 所有权，随 runtime.close() 自动关闭）
try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(new McpExtension(
                List.of(docsServer, billingServer),
                credentialResolver,
                ExecutionTraceBridge.noop()))
        .build()) {
    // 模型现在可直接调用 docs_* 与 billing_* 远程工具！
}
```

## 3. `McpServerConfig` 全部配置项

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `id` | `String` | 必填 | 服务唯一标识（同个 `McpExtension` 内禁止重复） |
| `endpoint` | `URI` | 必填 | MCP Streamable HTTP 端点 |
| `headers` | `Map<String, String>` | `Map.of()` | 静态附加 HTTP 头 |
| `timeout` | `Duration` | `30s` | 请求超时；懒发现阶段的整体截止时间为 `2 * timeout` |
| `requiresApproval` | `boolean` | **`true`** | 安全默认：远程 MCP 工具默认全部要求人工审批！仅对确认只读/安全的服务显式设为 `false` |
| `toolPrefix` | `String` | `null` | 工具前缀；非空时映射为 `<prefix>_<tool>`，为空时映射为 `mcp_<serverId>_<tool>`（超 64 字符自动截断并附 8 位 SHA-256） |
| `includeUserInSessionScope` | `boolean` | `false` | 是否将 `userId` 加入远端 `Mcp-Session-Id` 分桶（默认按 `serverId + tenantId + 凭据指纹` 隔离） |

### 远程工具适配默认标志（`McpToolAdapter`）

由于远程 MCP 工具的内部行为对宿主 JVM 不透明，`McpToolAdapter` 默认采用最安全的保守标志：
- `readOnly = false`
- `concurrencySafe = false`
- `evictable = true`、`prunable = true`
- `requiresApproval = config.requiresApproval()`（默认 `true`）
- `replayPolicy = ReplayPolicy.NEVER`（崩溃恢复时绝不盲目重放远程写操作）

## 4. 健康巡检、手动刷新与 Prompts / Resources 端口

### 查看服务可用性状态与主动刷新

```java
McpExtension mcp = new McpExtension(List.of(docsServer, billingServer));
mcp.refresh(); // 显式触发并发刷新（可选传入 CancellationToken）

for (McpServerStatus status : mcp.statuses()) {
    // errorMessage 已自动经 SensitiveDataSanitizer 脱敏并截断至 256 字符
    System.out.printf("server=%s available=%s tools=%d err=%s%n",
            status.serverId(), status.available(), status.toolCount(), status.errorMessage());
}
```

### 直接消费远端 MCP Prompts 与 Resources

`StreamableHttpMcpClient` 除了实现 `McpClient`（工具发现与调用），还实现了可选的 **`McpPromptClient`** 与 **`McpResourceClient`** 端口，支持游标自动翻页（上限 `1000` 页）、单响应 8 MiB 大小硬保护、401/403 响应体静默丢弃以及 SSE 早返回（收到匹配的 JSON-RPC 响应后立即返回，不被长连接阻塞）：

```java
import io.github.kongweiguang.ja.agent.mcp.McpRequestContext;
import io.github.kongweiguang.ja.agent.mcp.transport.StreamableHttpMcpClient;
import io.github.kongweiguang.ja.ai.stream.CancellationToken;

try (StreamableHttpMcpClient client = new StreamableHttpMcpClient(docsServer)) {
    client.initialize(CancellationToken.NONE);
    var resources = client.listResources(McpRequestContext.of("docs", sessionKey), CancellationToken.NONE);
    var prompts = client.listPrompts(McpRequestContext.of("docs", sessionKey), CancellationToken.NONE);
}
```

## 5. `StdioMcpTransport`（底层传输 SPI）

对于本地子进程型 MCP 服务，`io.github.kongweiguang.ja.agent.mcp.transport.StdioMcpTransport` 提供了直接基于 `ProcessBuilder`（无 Shell 注入风险）的 line-delimited JSON-RPC 2.0 传输实现，内置虚拟线程 stdout/stderr 抽取、有界脱敏 stderr 环形诊断缓冲（默认 64 行 / 16 KiB，`stderrDiagnostics()`）、`notifications/tools/list_changed` 监听与优雅 → 强制子进程树销毁。

::: tip 架构边界说明
当前 `StdioMcpTransport` 是底层 `McpTransport` SPI（用于自定义本地 JSON-RPC 传输或自建 `McpClient` 封装）；开箱即用的 `McpExtension(McpServerConfig...)` 默认装配的是面向后端微服务部署的 `StreamableHttpMcpClient`。如果业务需要把自定义 `McpClient` 挂入扩展，请使用 `new McpExtension(configs, clientFactory)` 构造函数。
:::
