---
title: Tools & Guardrails
description: Define tools with @JaTool, Tools.define, or AgentTool, inspect sealed ToolOrigin, and enforce security via ToolGuardrail and AgentMiddleware.
---

<!-- @author kongweiguang -->

- **Tool origin**: Never guess tool source from name prefixes. Use sealed **`ToolOrigin`** (`Local` / `Extension` / `Mcp`) via **`AgentTool.origin()`**.
- **`@JaTool` + `@JaParam`**: `@JaParam` has **no `name` attribute**; Ja reads compiled Java parameter names via `-parameters`. `ToolCallContext`, `CancellationToken`, and `ToolUpdateSink` are injected automatically and excluded from JSON Schema.
- **Guardrails**: Return `new GuardrailDecision.Allow()`, `new GuardrailDecision.Deny(reason)`, `new GuardrailDecision.Transform(arguments)`, `new GuardrailDecision.AskApproval(reason, argumentSummary)`, or `new GuardrailDecision.AskInput(title, description, schema)`.
- **Large output protection**: `DefaultToolOutputProjector` caps outputs at `64 KiB / 2,000 lines` using UTF-8-safe head+tail truncation while respecting `prunable = false`.
