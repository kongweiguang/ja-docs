---
title: MCP Extension (ja-agent-mcp)
description: Integrate external tools via Streamable HTTP and stdio MCP clients with McpEndpointPolicy SSRF guards, DispatchState/OUTCOME_UNKNOWN mapping, and ref-counted LRU+TTL sessions.
---

<!-- @author kongweiguang -->

`ja-agent-mcp` provides a lightweight, production-grade **Streamable HTTP MCP client** (protocol version `2025-03-26`), the **`McpExtension`** runtime extension, and the low-level **`StdioMcpTransport`** SPI.

## 1. Dependencies & Quick Setup

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-mcp</artifactId>
  <version>1.0.0</version>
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
mcp.onSnapshotChanged(() -> System.out.println("MCP tool snapshot refreshed"));

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(mcp)
        .build()) {
    // Remote MCP tools default to requiresApproval=true, replayPolicy=ReplayPolicy.NEVER
}
```

## 2. Production Security & Hardening

- **SSRF protection & disabled redirects**: `OkHttpStreamableTransport` **disables HTTP redirects by default** and supports **`McpEndpointPolicy`** to enforce allowed host/IP boundaries against SSRF.
- **`DispatchState` & `OUTCOME_UNKNOWN` mapping**: every remote MCP call tracks `NOT_SENT` / `MAY_HAVE_BEEN_SENT` / `RESPONSE_RECEIVED`. Timeouts or disconnects after dispatch (`McpTransportException`) map automatically to `ToolOutcomeUnknownException` for operator reconciliation.
- **Ref-counted LRU + TTL session pool**: `StreamableHttpMcpClient` manages remote `Mcp-Session-Id` handles partitioned by `serverId + tenantId + [userId] + sha256(credentialHeaders)`.
- **Redacted config**: `McpServerConfig.toString()` automatically redacts all header values.
- **Snapshot refresh hook**: `McpExtension.onSnapshotChanged(Runnable)` fires after `notifications/tools/list_changed` merges and publishes a newer snapshot.
- **Tool origin**: every MCP tool reports `ToolOrigin.Mcp` via `AgentTool.origin()` (never guess from prefixes).

## 3. `McpServerConfig` & `StdioMcpTransport`

| Field | Default | Description |
| --- | --- | --- |
| `id` | Required | Unique server identifier |
| `endpoint` | Required | Streamable HTTP endpoint URI |
| `headers` | `Map.of()` | Static extra HTTP headers (redacted in `toString()`) |
| `timeout` | `30s` | Request timeout (lazy discovery overall deadline `2 * timeout`) |
| `requiresApproval` | **`true`** | Safe default: remote tools require explicit human approval |
| `toolPrefix` | `null` | `<prefix>_<tool>` if non-blank, else `mcp_<id>_<tool>` |
| `includeUserInSessionScope` | `false` | Whether to partition remote sessions by `userId` |

`StdioMcpTransport` provides shell-injection-free local subprocess JSON-RPC 2.0 transport with **write timeout and cancellation**, **per-frame byte caps**, and a bounded redacted `stderrDiagnostics()` ring buffer.
