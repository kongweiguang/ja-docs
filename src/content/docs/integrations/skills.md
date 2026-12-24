---
title: Skills 与 JDBC 技能库
description: 使用渐进式懒加载 SKILL.md 目录、多租户 SkillScope 隔离、onSnapshotChanged 刷新钩子以及 ja-agent-skills-jdbc 单表数据库技能库。
---

<!-- @author kongweiguang -->

Ja 借鉴 Pi 的**渐进式懒加载 Skills** 理念：常驻提示词仅注入极简 `<available_skills>` 索引目录（上限 `16,384` 字符），仅当模型判断需要某项规范时才调用内置只读工具 `read_skill(name)`（`prunable = false`）按需加载完整 `SKILL.md` 正文。

## 1. 三大内置源与单租户挂载（`ja-agent-skills`）

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills</artifactId>
  <version>1.0.0</version>
</dependency>
```

| 内置 `SkillSource` | 常用构造（注意首参 `sourceId` 必填） | 说明 |
| --- | --- | --- |
| `FileSystemSkillSource` | `new FileSystemSkillSource("fs", Path.of("skills"))` | `toRealPath` 防逃逸、`NOFOLLOW_LINKS`、环路检测 |
| `ClasspathSkillSource` | `new ClasspathSkillSource("cp", "skills", "refund-sop")` | 打包 JAR 内需显式传入技能名列表 |
| `InMemorySkillSource` | `new InMemorySkillSource("mem", doc1, doc2)` | 测试或动态内存拼装 |

```java
import io.github.kongweiguang.ja.agent.skills.SkillsExtension;
import io.github.kongweiguang.ja.agent.skills.source.FileSystemSkillSource;
import java.nio.file.Path;

SkillsExtension skills = new SkillsExtension(new FileSystemSkillSource("fs", Path.of("skills")));
skills.onSnapshotChanged(() -> System.out.println("Skills 快照已刷新"));
```

## 2. 多租户动态隔离：`SkillsExtension.scoped(...)`

在多租户 SaaS 中，严禁把私有技能放进全局静态 `PromptSection`。使用 `SkillsExtension.scoped(SkillCatalogResolver)`：
- 全局静态 `PromptSection` 保持为空；
- 每轮推理按 `TurnContext.sessionKey()` 动态解析当前租户专属目录；
- `read_skill` 执行时再次按 `ToolCallContext.sessionKey()` 复核权限（解析返回 `null` 即 fail-closed 拒绝）。

## 3. JDBC 技能库（`ja-agent-skills-jdbc`）

完全独立于 `ja-agent-store-jdbc`，仅依赖 `ja-agent-skills` 与 JDK `javax.sql.DataSource`。

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills-jdbc</artifactId>
  <version>1.0.0</version>
</dependency>
```

### Schema 版本表与单表 `ja_skill`

Ja 1.0 新增 `ja_schema_version`（`component = 'agent-skills'`，`schema_version = 1`）与单表 `ja_skill`（复合主键 `(tenant_id, namespace, name)`，MySQL 8.4 强制 `utf8mb4_0900_bin`）：

```java
import io.github.kongweiguang.ja.agent.skills.SkillScope;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillSchema;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillSource;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillWriter;

// 导出 DDL 脚本（注意：这里使用 JdbcSkillSchema.Dialect，而非 store-jdbc 的 JdbcDialect！）
String skillDdl = JdbcSkillSchema.ddlScript(JdbcSkillSchema.Dialect.POSTGRESQL);

JdbcSkillSchema.install(dataSource);
SkillScope scope = new SkillScope("tenant-acme", "default");
JdbcSkillSource skillSource = new JdbcSkillSource(dataSource, scope);   // 运行时只读（list 不加载 body）
JdbcSkillWriter skillWriter = new JdbcSkillWriter(dataSource, scope);   // 管理端写入（原生原子 Upsert）
```
