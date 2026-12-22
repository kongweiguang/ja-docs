<!-- @author kongweiguang -->

# What is Ja?

Ja is a pure Java 21 backend AI Agent runtime. It composes model calls, tools, session state, approvals, and extensions through explicit ports so services can reason about tenant scope, persistence, and side effects.

## Design choices

Ja uses Pi-inspired dual loops. The inner loop handles model tool batches and steering messages; the outer loop consumes follow-up messages after a run finishes. Session history is an append-only tree: branching moves the tip without copying the full history. Provider protocols, storage, MCP, Skills, and telemetry are optional modules around a Spring-free core.

| Approach | Typical boundary | Ja's design |
| --- | --- | --- |
| Vendor model SDK | Calls to one provider | Route through `ModelRef` and protocol adapters without provider SDK types in core |
| Out-of-process Agent runtime | A separate runtime and IPC are acceptable | Run the Agent core inside a JDK 21 service |
| All-in-one AI platform | A complete opinionated platform is required | Choose model, storage, approval, and telemetry integrations independently |
| Ja | Backend Agent services | Explicit run handles, tenant keys, guardrails, and recovery ports |

## Eight modules

| Module | Responsibility |
| --- | --- |
| `ja-ai` | Model/message types, OpenAI Completions and Responses, Anthropic Messages, Mock, attachments, and bounded event streams |
| `ja-agent-core` | Dual loop, tools, session tree, approvals, structured output, sub-runs, Memory and JSONL stores |
| `ja-agent-store-jdbc` | JDBC SessionStore and ApprovalStore for PostgreSQL, MySQL, and H2 |
| `ja-agent-mcp` | Streamable HTTP MCP client, lazy discovery, and remote tool adapter |
| `ja-agent-skills` | `SKILL.md` sources, compact directory prompt, on-demand reads |
| `ja-agent-observability` | Micrometer metrics and Observation middleware |
| `ja-agent-spring-boot-starter` | Boot auto-configuration, `@JaTool` scanning, and `AgentSseBridge` |
| `ja-agent-solon-starter` | Solon SPI auto-configuration, explicit `Props` binding, `@JaTool` scanning, and optional `solon-web-sse` `AgentSseBridge` |

```text
Spring / Solon app ── starter / SSE ─┐
                                     ├── ja-agent-core ── ja-ai ── protocol adapters
Plain Java app ────── Ja.agent() ────┘       │
                            ┌────────┼────────┬──────────┐
                          JDBC      MCP    Skills   Observability
```

The `ja-ai` and `ja-agent-core` modules have no Spring, Solon, or Micrometer dependency. All artifacts are Apache-2.0, version `0.3.1`, and require JDK 21+.

[Quickstart](/en/guide/quickstart) · [Module coordinates](/en/reference/modules-and-deps)
