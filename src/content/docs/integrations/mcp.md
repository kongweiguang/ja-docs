---
title: MCP 扩展（ja-agent-mcp）
description: 使用 Streamable HTTP 与 stdio MCP 客户端接入外部工具，包含 McpEndpointPolicy SSRF 防护、DispatchState/OUTCOME_UNKNOWN 映射与会话 LRU+TTL 缓存。
---

<!-- @author kongweiguang -->

`ja-agent-mcp` 为 Ja 提供了轻量、生产级的 **Streamable HTTP MCP 客户端**（协议版本 `2025-03-26`）、**`StdioMcpClient` 本地子进程客户端**以及 **`McpExtension` 运行时扩展**，HTTP 与 stdio 共用同一套 `McpProtocolOperations` 组合实现。

## 1. 引入依赖与快速接入

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-mcp</artifactId>
  <version>0.3.4</version>
</dependency>
```

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.mcp.McpExtension;
import io.github.kongweiguang.ja.agent.mcp.McpServerConfig;
import java.net.URI;

McpExtension mcp = new McpExtension(
        new McpServerConfig("docs", URI.create("https://mcp.example.com/mcp")));
mcp.onSnapshotChanged(() -> System.out.println("MCP 工具快照已刷新"));

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(mcp)
        .build()) {
    // 远端 MCP 工具默认 requiresApproval=true, replayPolicy=ReplayPolicy.NEVER
}
```

## 2. 生产安全与硬化机制

- **SSRF 防护与禁重定向**：`OkHttpStreamableTransport` 默认**禁用 HTTP 重定向**，并支持通过 **`McpEndpointPolicy`** 校验目标域名/IP 边界，防止 SSRF 攻击。
- **`DispatchState` 与 `OUTCOME_UNKNOWN` 映射**：每次 MCP 远程调用精确区分 `NOT_SENT` / `MAY_HAVE_BEEN_SENT` / `RESPONSE_RECEIVED`。一旦在派发后遭遇超时或断连（`McpTransportException`），会自动映射为 `ToolOutcomeUnknownException` 并进入人工账本核对流程。
- **引用计数 LRU + TTL 会话池**：`StreamableHttpMcpClient` 通过引用计数、有界 LRU 与 TTL 管理远端 `Mcp-Session-Id`（按 `serverId + tenantId + [userId] + sha256(credentialHeaders)` 隔离）。
- **配置脱敏**：`McpServerConfig.toString()` 自动脱敏全部请求头值。
- **快照变更钩子**：`McpExtension.onSnapshotChanged(Runnable)` 在收到 `notifications/tools/list_changed` 并完成合并刷新后触发通知。
- **工具来源识别**：所有 MCP 工具的 `AgentTool.origin()` 均为 `ToolOrigin.Mcp`（不要用前缀猜测来源）。

## 3. `McpServerConfig` 与 `StdioMcpTransport`

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `id` | 必填 | 服务唯一标识 |
| `endpoint` | 必填 | Streamable HTTP 端点 |
| `headers` | `Map.of()` | 静态附加 HTTP 头（`toString()` 自动脱敏） |
| `timeout` | `30s` | 请求超时（懒发现整体截止 `2 * timeout`） |
| `requiresApproval` | **`true`** | 安全默认：远程工具默认强制人工审批 |
| `toolPrefix` | `null` | 非空则 `<prefix>_<tool>`，否则 `mcp_<id>_<tool>` |
| `includeUserInSessionScope` | `false` | 是否将 `userId` 纳入远端会话分桶 |

`StdioMcpTransport` 提供无 Shell 注入风险的本地子进程 JSON-RPC 2.0 传输，具备**写入超时与取消控制**、**单帧字节上限**、有界脱敏 `stderrDiagnostics()` 环形缓冲以及 **`environmentFingerprint()`**（按长度前缀 SHA-256 覆盖传输类型、argv、规范化工作目录、环境变量键与值摘要及可选 `environmentRevision`，不含 PID/代际/超时）。

## 4. `StdioMcpClient` 与 `McpExtension.stdio(...)`

```java
import io.github.kongweiguang.ja.agent.mcp.McpExtension;
import io.github.kongweiguang.ja.agent.mcp.McpServerConfig;
import java.util.List;

McpServerConfig stdioCfg = McpServerConfig.stdio("filesystem"); // 生成安全不透明 stdio:<id> URI
try (McpExtension stdioMcp = McpExtension.stdio(
        stdioCfg, List.of("npx", "-y", "@modelcontextprotocol/server-filesystem", "/workspace"))) {
    // OWNED 生命周期：关闭 McpExtension 时自动销毁子进程
}
```

- **代际绑定单次握手（`StdioSession`）**：仅 `acquireSession()` 允许拉起子进程；同代并发首次调用只发送一次 `initialize` + `notifications/initialized`，单个等待者取消不影响其他调用者；进程崩溃后下次操作在新代际自动重握手，分页严格绑定单代际。
- **重启后 Schema 漂移保护**：`StdioMcpClient` 记录工具描述与 schema 摘要；子进程重启后若工具消失或定义漂移，在写入 `tools/call` 前直接返回 `NOT_SENT` 并异步触发 `tools/list_changed`。
- **统一 JSON-RPC 错误分类**：预执行协议拒绝码（`-32700`、`-32600`、`-32601`、`-32602`）映射为 `definitiveRejection = true`；服务端内部/未知错误码（`-32603`、`-32000..-32099`）映射为 `OUTCOME_UNKNOWN`。
- **HTTP/stdio 边界校验**：`StreamableHttpMcpClient`、`McpEndpointPolicy` 与默认 HTTP `McpExtension` 构造函数会显式拒绝 `stdio:` URI。
