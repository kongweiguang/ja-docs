---
title: Skills 与 JDBC 技能库
description: 从零编写规范的 SKILL.md、组织目录、配置多租户 SkillScope 隔离与优先级覆盖，以及使用 ja-agent-skills-jdbc 单表数据库技能库。
---

<!-- @author kongweiguang -->

Ja 借鉴 Pi 的**渐进式懒加载 Skills** 理念：不要把所有业务 SOP、规范文档一股脑塞进 `systemPrompt`！Ja 常驻提示词仅注入极简的 `<available_skills>` 索引目录（上限 **`16,384` 字符**），只有当模型判断某项任务匹配时，才主动调用内置只读工具 `read_skill(name)`（`prunable = false`，不受 Tier-1 裁剪）按需加载完整 `SKILL.md` 正文。

```mermaid
flowchart LR
    A["启动 / reload()<br/>仅 list() 扫描元数据"] --> B["注入极简 &lt;available_skills&gt;<br/>(name + description, &lt;= 16,384 字符)"]
    B --> C["模型判断需要某项 SOP<br/>调用 read_skill(name)"]
    C --> D["load(name) 按需读取完整正文<br/>(prunable = false)"]
```

## 1. 如何编写 `SKILL.md` 与组织目录

### 目录组织规则

`FileSystemSkillSource` 支持以下两种结构：

```text
skills/
├── refund-sop/                # 推荐：以技能命名的子目录（含 SKILL.md 视为技能边界，不再往下遍历）
│   ├── SKILL.md
│   └── examples.md            # 同目录下的辅助文件不会被误扫成独立技能
├── release-checklist/
│   └── SKILL.md
└── quick-tone-guide.md        # 也支持直接在根目录放置 *.md 文件
```

### 一份可直接复制使用的 `SKILL.md` 示例

```markdown
---
name: refund-sop
description: 处理电商订单退款、部分退款及异常赔付时的标准操作流程与风控规则。
tags:
  - order
  - refund
  - sop
disable-model-invocation: false
---

# 订单退款标准操作流程

1. 必须先调用 `query_order` 核验订单状态与实付金额。
2. 单笔退款 > 500 元时，如实说明需财务复核，由系统挂起人工审批。
3. 单笔退款 > 10,000 元时，告知用户转线下专员处理，禁止发起自动退款。
```

### Frontmatter 字段与安全限制一览

| 字段 | 必填 | 格式与硬限制 |
| --- | --- | --- |
| `name` | **是** | **ASCII 小写 kebab-case**：正则 `[a-z0-9]+(?:-[a-z0-9]+)*`，最长 **64** 字符（例如 `refund-sop`） |
| `description` | **是** | 非空字符串，最长 **1,024** 字符（会注入 `<available_skills>`，写清“何时使用”） |
| `tags` | 否 | 字符串数组，元素均须非空（仅作分类元数据） |
| `disable-model-invocation` | 否 | 严格布尔值（**注意是 kebab-case，不是驼峰**），默认 `false`；设为 `true` 时不注入模型目录 |

其他安全限制（由 `SkillMarkdownParser` 与 `SkillDocument` 强制执行）：
- 文件必须以独立行 `---` 开头并闭合 YAML frontmatter；
- 单文件最大 **1 MiB** UTF-8 字节（正文上限 `1,000,000` 字符）；
- 严格 UTF-8 校验（拒绝非法字节序列）；
- **禁止 YAML alias/anchor**；YAML 深度上限 `20`、token 上限 `2,048`、单对象最多 `128` 字段、单数组最多 `256` 元素、单标量最多 `16 KiB`；
- `FileSystemSkillSource` 启用 `toRealPath` 防目录逃逸、`NOFOLLOW_LINKS` 防符号链接越权与环路检测。

## 2. 三大内置源与单租户挂载（`ja-agent-skills`）

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills</artifactId>
  <version>0.3.3</version>
</dependency>
```

| 内置 `SkillSource` | 常用构造（注意首参 `sourceId` 必填） | 说明 |
| --- | --- | --- |
| `FileSystemSkillSource` | `new FileSystemSkillSource("fs", Path.of("skills"))` | 扫描本地目录；可选第 3 参 `priority` |
| `ClasspathSkillSource` | `new ClasspathSkillSource("cp", "skills", "refund-sop")` | 打包 JAR 内需显式传入技能名列表（可选 `priority`） |
| `InMemorySkillSource` | `new InMemorySkillSource("mem", doc1, doc2)` | 测试或动态内存拼装 |

**多源优先级覆盖**：`SkillCatalog` 按 **`priority` 降序**合并（数值越大优先级越高；同值按注册顺序先注册先赢）。例如把租户 DB 源设为 `100`、内置 Classpath 源设为 `0`，同名技能会优先使用租户定制版本：

```java
import io.github.kongweiguang.ja.agent.skills.SkillCatalog;
import io.github.kongweiguang.ja.agent.skills.SkillsExtension;
import io.github.kongweiguang.ja.agent.skills.source.ClasspathSkillSource;
import io.github.kongweiguang.ja.agent.skills.source.FileSystemSkillSource;
import java.nio.file.Path;

SkillCatalog catalog = new SkillCatalog(
        new FileSystemSkillSource("override", Path.of("skills"), 100),
        new ClasspathSkillSource("builtin", "skills", 0, "refund-sop"));

SkillsExtension skills = new SkillsExtension(catalog);
skills.onSnapshotChanged(() -> System.out.println("Skills 快照已刷新"));
```

## 3. 多租户动态隔离：`SkillsExtension.scoped(...)`

在多租户 SaaS 中，**严禁把租户私有技能放进全局静态 `PromptSection`**。使用 `SkillsExtension.scoped(SkillCatalogResolver)`：
- 全局静态 `PromptSection` 保持为空（绝不污染其他租户的 System Prompt 前缀与 Prompt Cache）；
- 每轮推理通过 `ContextContributor` 按 `TurnContext.sessionKey()` 动态解析当前租户专属目录；
- `read_skill` 执行时再次按 `ToolCallContext.sessionKey()` 复核权限（解析器返回 `null` 即 fail-closed 抛异常拒绝）。

## 4. JDBC 技能库（`ja-agent-skills-jdbc`）

完全独立于 `ja-agent-store-jdbc`，仅依赖 `ja-agent-skills` 与 JDK `javax.sql.DataSource`。

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills-jdbc</artifactId>
  <version>0.3.3</version>
</dependency>
```

### Schema 版本表与单表 `ja_skill`

Ja 0.3.3 新增 `ja_schema_version`（`component = 'agent-skills'`，`schema_version = 1`）与单表 `ja_skill`（复合主键 `(tenant_id, namespace, name)`，MySQL 8.4 强制 `utf8mb4_0900_bin`）。注意 **`SkillScope` 的 `tenantId` / `namespace` 严禁包含首尾空白或 NUL 字符**。

### 完整读写分离示例（管理端写入 + 运行时多租户读取）

```java
import io.github.kongweiguang.ja.agent.skills.SkillCatalog;
import io.github.kongweiguang.ja.agent.skills.SkillDescriptor;
import io.github.kongweiguang.ja.agent.skills.SkillDocument;
import io.github.kongweiguang.ja.agent.skills.SkillScope;
import io.github.kongweiguang.ja.agent.skills.SkillsExtension;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillSchema;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillSource;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillWriter;
import io.github.kongweiguang.ja.agent.skills.source.ClasspathSkillSource;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import javax.sql.DataSource;

// 1. 导出 DDL 或幂等建表（注意：使用 JdbcSkillSchema.Dialect，而非 store-jdbc 的 JdbcDialect！）
String skillDdl = JdbcSkillSchema.ddlScript(JdbcSkillSchema.Dialect.POSTGRESQL);
JdbcSkillSchema.install(dataSource);

// 2. 管理端：为租户 tenant-acme 写入/覆盖一条技能（原生原子 Upsert，含死锁/串行化有限重试）
SkillScope acmeScope = SkillScope.forTenant("tenant-acme"); // namespace="default"
JdbcSkillWriter writer = new JdbcSkillWriter(dataSource, acmeScope);
SkillDescriptor descriptor = new SkillDescriptor(
        "refund-sop",
        "Acme 租户专属退款与赔付标准流程",
        "admin-portal",
        List.of("order", "refund"),
        false,
        "jdbc://tenant-acme/refund-sop");
writer.save(new SkillDocument(descriptor, "# Acme 退款流程\n\n单笔超 200 元需主管审批。"));

// 3. 运行时：只读 JdbcSkillSource（list 阶段不加载正文）+ scoped 多租户隔离 + 内置兜底
var builtin = new ClasspathSkillSource("builtin", "skills", 0, "refund-sop");
var catalogCache = new ConcurrentHashMap<String, SkillCatalog>();
SkillsExtension scopedSkills = SkillsExtension.scoped(sessionKey ->
        catalogCache.computeIfAbsent(
                sessionKey.tenantId(),
                tenantId -> new SkillCatalog(
                        new JdbcSkillSource(dataSource, SkillScope.forTenant(tenantId), 100),
                        builtin)));
```

> **缓存刷新提示**：当管理端通过 `JdbcSkillWriter` 更新某租户技能后，调用对应租户 `SkillCatalog.reload()`（或清除该租户缓存项）即可在下一轮推理生效；单租户模式下调用 `skills.reload()` 会触发 `onSnapshotChanged` 监听。
