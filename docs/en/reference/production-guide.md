<!-- @author kongweiguang -->

# Production Guide

1. **One `AgentRuntime` per process**: Configure explicit `.instanceId(hostname)`, `.shutdownTimeout(Duration.ofSeconds(15))`, and close cleanly on shutdown.
2. **Server-side authorization**: Build `SessionKey(tenantId, userId, sessionId)` strictly from authenticated server context. Never trust client-supplied tenant IDs.
3. **Production persistence & recovery**: Use `JdbcAgentStore` (PostgreSQL 16 or MySQL 8.4 with `utf8mb4_0900_bin`), enable `.autoRecovery(true)`, and attach client `operationKey` to write endpoints.
4. **High-risk tool controls**: Mark mutating tools `requiresApproval = true` and `ReplayPolicy.NEVER`; alert on `ja.agent.tool.outcome.unknown > 0` and expose an operator workflow for `session.resolveUnknownOutcome(...)`.
5. **Sandbox boundaries**: Use `ja-agent-sandbox-docker` (`networkMode="none"`, `readOnlyRootfs(true)`, non-root `containerUser`) for untrusted code/commands; keep local commands disabled in multi-tenant servers.
6. **SSE proxies**: Disable response buffering (`proxy_buffering off`), set proxy read timeout `>= ja.agent.sse.max-timeout`, forward `Last-Event-ID`, and reconcile UI state on `stream.gap` frames.
