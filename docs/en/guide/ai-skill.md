<!-- @author kongweiguang -->

# AI Coding Skill (`SKILL.md`)

Ja ships a ready-to-use [`SKILL.md`](https://github.com/kongweiguang/Ja/blob/main/SKILL.md) at the repository root so coding assistants like Claude Code, Cursor, Codex, and Antigravity generate accurate Ja `0.3.0` code on the first try.

## Install into your project

::: code-group

```bash [Antigravity / Codex / General]
mkdir -p .agents/skills/ja-agent
curl -fsSL https://raw.githubusercontent.com/kongweiguang/Ja/main/SKILL.md \
  -o .agents/skills/ja-agent/SKILL.md
```

```bash [Claude Code]
mkdir -p .claude/skills/ja-agent
curl -fsSL https://raw.githubusercontent.com/kongweiguang/Ja/main/SKILL.md \
  -o .claude/skills/ja-agent/SKILL.md
```

```powershell [Windows PowerShell]
New-Item -ItemType Directory -Force -Path ".agents/skills/ja-agent" | Out-Null
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/kongweiguang/Ja/main/SKILL.md" `
  -OutFile ".agents/skills/ja-agent/SKILL.md"
```

:::

## What it prevents

- Creating a new `AgentRuntime` per HTTP request instead of sharing one singleton instance.
- Using non-existent APIs such as `batch.requests()` (it is `batch.approvals()`), `@JaParam(name = "...")` (names come from `-parameters`), `GuardrailDecision.allow()` (it is `new GuardrailDecision.Allow()`), or `OutputStrategyMode.NATIVE_SCHEMA` (it is `NATIVE_JSON_SCHEMA`).
- Aborting background `AgentRun` instances when an SSE emitter disconnects.
- Pulling banned vendor AI SDKs or Jackson 3 transitively.

## Example prompts

- "Build a Solon controller using `ja-agent-solon-starter` with a `query_order` `@JaTool` and reconnectable SSE."
- "Add HITL approval for `refund_order` and resume the exact same run from a separate endpoint."
- "Extract incident summaries into a Java Record using `OutputContracts.forRecord`."

[Quickstart](/en/guide/quickstart) · [Spring Boot](/en/guide/spring-boot) · [Solon](/en/guide/solon)
