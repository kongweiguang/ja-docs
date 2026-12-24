---
title: MCP Extension (ja-agent-mcp)
description: Integrate external tools via Streamable HTTP and stdio MCP clients with McpEndpointPolicy SSRF guards, DispatchState/OUTCOME_UNKNOWN mapping, and ref-counted LRU+TTL sessions.
---

<!-- @author kongweiguang -->

`ja-agent-mcp` provides a lightweight, production-grade **Streamable HTTP MCP client** (protocol version `2025-03-26`), a complete **`StdioMcpClient` subprocess client**, and the **`McpExtension`** runtime extension, sharing one `McpProtocolOperations` composition layer across both transports.

## 1. Dependencies & Quick Setup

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

`StdioMcpTransport` provides shell-injection-free local subprocess JSON-RPC 2.0 transport with **write timeout and cancellation**, **per-frame byte caps**, a bounded redacted `stderrDiagnostics()` ring buffer, and **`environmentFingerprint()`** (length-prefixed SHA-256 over transport type, argv, normalized workdir, sorted env keys with hashed values, and optional `environmentRevision`; excludes PID/generation/timeout).

## 4. `StdioMcpClient` & `McpExtension.stdio(...)`

```java
import io.github.kongweiguang.ja.agent.mcp.McpExtension;
import io.github.kongweiguang.ja.agent.mcp.McpServerConfig;
import java.util.List;

McpServerConfig stdioCfg = McpServerConfig.stdio("filesystem"); // safe opaque stdio:<id> URI
try (McpExtension stdioMcp = McpExtension.stdio(
        stdioCfg, List.of("npx", "-y", "@modelcontextprotocol/server-filesystem", "/workspace"))) {
    // OWNED lifecycle: closing McpExtension always destroys the subprocess
}
```

- **Generation-bound single-flight handshake (`StdioSession`)**: only `acquireSession()` may spawn a subprocess; concurrent first callers share one `initialize` + `notifications/initialized` exchange, cancelling one waiter never cancels peers, restarts re-handshake cleanly on the new generation, and pagination stays pinned to one generation.
- **Post-restart schema drift protection**: `StdioMcpClient` tracks canonical tool descriptor digests; if a tool vanishes or drifts across a restart, `tools/call` fails before dispatch with `NOT_SENT` and emits `tools/list_changed` asynchronously.
- **Unified JSON-RPC error classification**: pre-execution protocol errors (`-32700`, `-32600`, `-32601`, `-32602`) set `definitiveRejection = true`; internal/server/unknown codes (`-32603`, `-32000..-32099`) map to `OUTCOME_UNKNOWN`.
- **HTTP/stdio guardrails**: `StreamableHttpMcpClient`, `McpEndpointPolicy`, and HTTP-default `McpExtension` constructors fail fast when given `stdio:` URIs.
