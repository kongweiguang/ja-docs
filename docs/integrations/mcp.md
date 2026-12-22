<!-- @author kongweiguang -->

# MCP（Model Context Protocol）

`ja-agent-mcp` 提供 Streamable HTTP MCP client，并将远端 tool descriptor 适配成 `AgentTool`。`McpExtension` 是 `AgentExtension`，客户端在扩展关闭时释放。

## 配置 server

```java
McpServerConfig docs = new McpServerConfig(
        "docs", URI.create("https://mcp.example.com/mcp"));
McpExtension mcp = new McpExtension(docs);

try (AgentRuntime runtime = Ja.agent()
        .model(ModelRef.openAi("gpt-4.1-mini"))
        .extension(mcp)
        .build()) {
    // MCP tool discovery occurs lazily as the runtime composes extension tools.
}
```

完整构造器还支持 headers、operation timeout、是否要求审批及 tool prefix。`McpServerConfig(id, endpoint)` 默认 30 秒单次 transport timeout，并要求审批。含授权信息的 headers 应从 Secret Manager 注入，诊断日志中不要打印。

## 懒发现与故障隔离

- `tools()` / `statuses()` 首次使用时启动发现；`refresh()` 可显式刷新快照。
- 每个 server 有自己的 client、健康状态和发现任务。
- 单个 server 连接或发现失败不会阻止其他健康 server 提供工具。
- 发现后使用的 tool schema 和调用参数仍经过 Ja 核心工具执行边界；远端工具的授权和副作用需要按内部工具同样评估。

::: warning MCP 端点信任
只有连接到管理员批准的 MCP endpoint。设置出口访问策略、TLS 校验和请求超时；MCP server 返回的工具描述及结果都应当视为外部输入。
:::

[Skills 懒加载](/integrations/skills) · [工具守卫](/core/tools-and-guardrails)
