<!-- @author kongweiguang -->

# Skills：按需加载 `SKILL.md`

写给 Agent 的领域操作手册（比如故障排查步骤、代码审查清单、SQL 规范）往往很长。如果每次对话都全塞进 system prompt，既浪费 token 又干扰注意力。`ja-agent-skills` 采用**渐进式加载**：平时只把简短目录注入提示词，模型真需要时再调用 `read_skill` 读取完整正文。

## 1. 添加依赖

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills</artifactId>
  <version>0.3.0</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-skills:0.3.0")
}
```

:::

## 2. 写一个 `SKILL.md`

每个 Skill 是一个带 YAML frontmatter 的 Markdown 文件，放在 `skills/<skill-name>/SKILL.md`：

```markdown
---
name: incident-triage
description: 线上故障排查步骤：收集告警、核对版本和检查错误率。
---

# 线上故障排查

1. 记录告警时间、部署版本和受影响的租户范围。
2. 先检查服务健康状态与最近 15 分钟错误率，不要在定位前直接回滚。
3. 将排查结论按「现象 / 根因 / 建议动作」输出。
```

`name` 是稳定标识，`description` 决定模型什么时候会想到去读取它，写得越具体越好。不要在 Skill 文件里放密码或用户隐私。

## 3. 接入运行时

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.skills.application.SkillsExtension;
import io.github.kongweiguang.ja.skills.infrastructure.FileSystemSkillSource;
import java.nio.file.Path;

SkillsExtension skills = new SkillsExtension(
        new FileSystemSkillSource(Path.of("skills")));

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(skills)
        .build()) {
    // 系统提示词只包含 skill 名称 + 描述；模型按需调用 read_skill 读取正文
    var result = runtime.openSession()
            .prompt("线上订单服务突然 502 了，帮我按规范排查。")
            .result().toCompletableFuture().join();
    System.out.println(result.finalMessage().text());
}
```

支持三种来源，在 Spring Boot / Solon 中注册为 `AgentExtension` Bean 即可自动挂载：

| 来源类 | 内容位置 | 适用场景 |
| --- | --- | --- |
| `FileSystemSkillSource` | 外部目录 | 团队可独立热更新的操作手册 |
| `ClasspathSkillSource` | `src/main/resources` | 随应用发版打包的固定技能 |
| `InMemorySkillSource` | 内存字符串 | 单元测试或动态生成目录 |

## 它的工作流程

```text
启动时：扫描 Skill 目录 ──► 仅注入 [name + description] 到系统提示词
运行时：用户提问命中某技能 ──► 模型调用只读工具 read_skill("incident-triage") ──► 按正文步骤执行
```

解析器按 UTF-8 字节读取，并对文件大小和 YAML 节点数设置了上限，避免异常文件拖垮内存。

[MCP 集成](/integrations/mcp) · [工具与安全守卫](/core/tools-and-guardrails)
