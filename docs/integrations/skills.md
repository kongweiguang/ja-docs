<!-- @author kongweiguang -->

# Skills：按需加载 `SKILL.md`

`ja-agent-skills` 将一个或多个 `SkillSource` 汇入 `SkillCatalog`。`SkillsExtension` 只把可见 skill 的名称和描述放进 prompt；Markdown 正文留在来源中，由只读 `read_skill` 工具按需读取。

## 来源类型

| Source | 内容位置 | 常见用途 |
| --- | --- | --- |
| `FileSystemSkillSource` | 服务配置目录 | 可独立更新的团队技能 |
| `ClasspathSkillSource` | classpath 资源 | 随应用版本发布的固定技能 |
| `InMemorySkillSource` | 应用构造的内存内容 | 测试与动态生成目录 |

```java
SkillsExtension skills = new SkillsExtension(
        new FileSystemSkillSource(Path.of("skills")));
```

`SkillsExtension` 作为 runtime extension 提供 `read_skill`，目录正文不随每次模型请求全部注入，控制 token 消耗并保留按需访问边界。

## 文件格式

一个 Markdown skill 文件以 YAML frontmatter 开始；`name` 与 `description` 为必需字段，关闭 frontmatter 后接 Markdown 正文：

```markdown
---
name: incident-triage
description: Steps for investigating a production incident.
---

# Incident triage

1. Capture the alert, deployment revision, and affected tenant scope.
2. Check service health and recent error rates before proposing a change.
```

名称是稳定的 skill 标识；描述用于帮助模型判断何时加载完整指南。不要把密码、token 或个人数据放进 frontmatter 或正文。文件按 UTF-8 解析，解析器为输入大小和 YAML 结构设置了边界。

::: tip 目录最小化
将可用 skill 的 description 写成短而可区分的摘要；正文只在当前任务匹配时读取。对动态文件系统 source 限制目录权限，并把它视为应用配置输入。
:::

[工具 schema 与输出约束](/core/tools-and-guardrails) · [MCP 集成](/integrations/mcp)
