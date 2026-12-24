---
title: MCP Extension
description: Streamable HTTP & stdio MCP client with McpEndpointPolicy SSRF guard, DispatchState/OUTCOME_UNKNOWN mapping, and ref-counted session caching.
---

<!-- @author kongweiguang -->

```java
McpExtension mcp = new McpExtension(
        new McpServerConfig("docs", URI.create("https://mcp.example.com/mcp")));
mcp.onSnapshotChanged(() -> log.info("MCP tools refreshed"));
```

- **Security defaults**: `requiresApproval = true`, `ReplayPolicy.NEVER`, HTTP redirects disabled by default, optional `McpEndpointPolicy` SSRF guard, and redacted `McpServerConfig.toString()`.
- **Reliability**: `DispatchState` (`NOT_SENT` / `MAY_HAVE_BEEN_SENT` / `RESPONSE_RECEIVED`) maps ambiguous `McpTransportException` failures to `OUTCOME_UNKNOWN`.
- **Caching & origin**: Ref-counted bounded LRU+TTL session cache; remote tools report `ToolOrigin.Mcp`.
- **Stdio**: `StdioMcpTransport` enforces write timeouts, cancellation, and single-frame byte limits.
