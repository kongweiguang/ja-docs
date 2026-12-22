<!-- @author kongweiguang -->

# AI 编程 Skill（`SKILL.md`）

如果你平时用 Claude Code、Cursor、Codex 或 Antigravity 写代码，可以直接把 Ja 自带的 `SKILL.md` 放进项目。它相当于一份专门给 AI 看的速查手册，里面写清了 Ja `0.3.0` 的全部模块坐标、容易写错的 API 对照表，以及经过核对的代码模板。

## 文件在哪里？

Skill 源文件位于 Ja 主仓库根目录：

- [`SKILL.md`](https://github.com/kongweiguang/Ja/blob/main/SKILL.md)

## 安装到你的项目

把 `SKILL.md` 复制到对应工具的技能目录即可：

::: code-group

```bash [Antigravity / Codex / 通用]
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

如果本地已经克隆了 Ja 仓库，也可以直接复制仓库根目录的 `SKILL.md`，不需要联网下载。

## 它能帮 AI 避开哪些坑？

| 容易写错的地方 | `SKILL.md` 里的正确约束 |
| --- | --- |
| 每次请求都新建 `AgentRuntime` | 应用级单例共享，按请求 `openSession(SessionKey)` |
| 误写 `batch.requests()` | 提示使用 `batch.approvals()` 和 `view.request().approvalId()` |
| 误写 `@JaParam(name = "...")` | 明确 `@JaParam` 没有 `name` 属性，必须配合 `-parameters` |
| 误写 `GuardrailDecision.allow()` | 给出 sealed record 构造 `new GuardrailDecision.Allow()` / `Deny` / `Transform` / `Ask` |
| 误用 `OutputStrategyMode.NATIVE_SCHEMA` | 明确枚举名为 `NATIVE_JSON_SCHEMA`，并推荐 `OutputContracts.forRecord(...)` |
| 误将 SSE 断连写成 `run.abort()` | 明确断连只释放订阅句柄，不能取消后台运行 |
| 混入厂商 SDK 或 Jackson 3 | 禁止 `com.openai:*`、`com.anthropic:*`、`tools.jackson.core:*` |

## 常用提问示例

装好 Skill 后，可以直接这样跟助手沟通：

- “用 Ja `0.3.0` + Solon Starter 写一个带 `query_order` 工具和可重连 SSE 的 Controller。”
- “给 `refund_order` 加上 HITL 人工审批，并在另一个接口里批准后恢复原 `AgentRun`。”
- “用 `OutputContracts.forRecord` 把故障日志分析结果提取成 Java Record。”
- “用 `MockModelProvider` 给我的工具调用链路补一段离线单元测试。”

[快速开始](/guide/quickstart) · [Spring Boot 集成](/guide/spring-boot) · [Solon 集成](/guide/solon)
