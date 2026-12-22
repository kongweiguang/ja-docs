<!-- @author kongweiguang -->

# AI 编程 Skill（`SKILL.md`）

如果你正在使用 **Claude Code**、**Cursor**、**Codex** 或 **Antigravity** 等 AI 编程助手开发基于 Ja 1.0 的 Java 后端应用，建议将官方 `ja-agent` Skill 安装到你的业务仓库中。

## 为什么推荐安装？

大模型在没有项目上下文时，很容易混淆不同 Java Agent 框架的 API，或生成旧版 `0.3.x` 的废弃包名和类名。官方 `SKILL.md` 收录了：

- **Ja 1.0.0 全套 12 个库模块的 Maven 坐标与根包名**；
- **红线规范（NEVER / ALWAYS）**：如禁止按请求创建 `AgentRuntime`、禁止硬编码密钥、禁止在虚拟线程中依赖 `ThreadLocal`、禁止在 SSE 断线时取消 `AgentRun`；
- **高频 API 防错对照表**：精准纠正 `.sessionStore()` → `.store()`、`approval` → `suspension`、`AgentRun<T>` 统一返回、`GuardrailDecision` 5 种形态、`PromptSection(name, order, content)` 参数顺序等常见幻觉；
- **10 段经源码与测试验证的开箱代码模板**：覆盖纯 Java、流式事件、工具与守卫、HITL 审批、结构化输出、多模态与子任务、Spring Boot、Solon、生产扩展及单元测试。

## 安装方式

从主仓库获取最新的 [`SKILL.md`](https://github.com/kongweiguang/Ja/blob/main/SKILL.md) 并放入你的业务项目对应的 Skills 目录即可：

::: code-group

```bash [通用 (.agents/skills — Codex / Antigravity / Cursor)]
mkdir -p .agents/skills/ja-agent
curl -fsSL https://raw.githubusercontent.com/kongweiguang/Ja/main/SKILL.md \
  -o .agents/skills/ja-agent/SKILL.md
```

```bash [Claude Code (.claude/skills)]
mkdir -p .claude/skills/ja-agent
curl -fsSL https://raw.githubusercontent.com/kongweiguang/Ja/main/SKILL.md \
  -o .claude/skills/ja-agent/SKILL.md
```

```powershell [Windows PowerShell]
New-Item -ItemType Directory -Force -Path .agents\skills\ja-agent | Out-Null
Invoke-WebRequest `
  -Uri https://raw.githubusercontent.com/kongweiguang/Ja/main/SKILL.md `
  -OutFile .agents\skills\ja-agent\SKILL.md
```

:::

## 高频防错速览（Ja 1.0.0）

| 常见错误 / 旧版 `0.3.x` 写法 | Ja 1.0.0 正确写法 |
| --- | --- |
| `Ja.agent().sessionStore(store)` | `Ja.agent().store(store)` |
| `session.prompt(text, operationKey)` | `session.start(RunRequest.<String>builder().text(text).operationKey(opKey).build())` |
| `StructuredAgentRun<T>` / `.structuredResult()` | 统一 `AgentRun<T>` / `.result()` → `CompletionStage<AgentResult<T>>` |
| `session.pendingApprovals()` / `session.resume(...)` | `session.openSuspension(runId)` / `session.submitSuspension(runId, batchId, submission)` |
| `new FileSystemSkillSource(Path.of("skills"))` | `new FileSystemSkillSource("fs", Path.of("skills"))`（首参 `sourceId` 必填） |
| `new WorkspaceExtension(provider, policy)` | `new WorkspaceExtension(provider)`（单一策略源 `provider.policy()`） |
| `new PromptSection(name, content, order)` | `new PromptSection(name, order, content)`（`order` 在 `content` 之前） |
| `run.events().onEvent(event -> ...)` 直接当 `AgentEvent` | 回调参数是 `SequencedEvent<AgentEvent>`，需用 `sequenced.event()` 解包 |
| `InMemorySessionStore` / `JdbcSessionStore` | `InMemoryAgentStore` / `JsonlAgentStore` / `JdbcAgentStore` |
