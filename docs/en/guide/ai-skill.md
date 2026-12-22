<!-- @author kongweiguang -->

# AI Coding Skill (`SKILL.md`)

Install the official Ja `1.0.0` [`SKILL.md`](https://github.com/kongweiguang/Ja/blob/main/SKILL.md) so AI coding assistants (Claude Code, Cursor, Codex, Antigravity) generate accurate Ja `1.0.0` APIs without hallucinating deprecated `0.3.x` packages or signatures.

```bash
mkdir -p .agents/skills/ja-agent
curl -fsSL https://raw.githubusercontent.com/kongweiguang/Ja/main/SKILL.md \
  -o .agents/skills/ja-agent/SKILL.md
```

The skill includes all 12 library module coordinates, critical NEVER/ALWAYS runtime rules, an anti-hallucination API checklist, and 10 verified Java 21 recipes.
