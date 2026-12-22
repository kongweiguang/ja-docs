<!-- @author kongweiguang -->

# Skills 目录与 JDBC 技能库

很多团队在构建复杂 Agent 时，容易把几十页业务 SOP、规范文档和排查手册全部塞进 `systemPrompt`——结果不仅每次请求白白消耗几万 Token，还会严重稀释模型注意力。

Ja 借鉴 Pi 的 **渐进式懒加载 Skills** 理念：
1. **常驻上下文只注入极简索引目录**（`<available_skills>`，仅含技能名与简短描述，上限 `16,384` 字符）；
2. **仅当模型判断当前任务需要某项技能时**，才调用内置只读工具 **`read_skill(name)`** 按需加载完整 `SKILL.md` 正文；
3. 支持**文件系统、Classpath、内存与关系型数据库（`ja-agent-skills-jdbc`）**多种来源，并原生支持 **`SkillScope(tenantId, namespace)` 多租户隔离**。

## 1. `SKILL.md` 规范与安全解析上限

每个 Skill 是一份带 YAML Frontmatter 的 Markdown 文档（推荐按目录 `<skill-name>/SKILL.md` 或根目录下 `<skill-name>.md` 组织）：

```markdown
---
name: order-refund-sop
description: 处理已支付订单的退款审核、金额核对与风险拦截标准作业流程
tags:
  - finance
  - refund
disable-model-invocation: false
---

# 订单退款标准作业流程（SOP）

1. 先调用 `query_order` 核实订单状态是否为 `PAID` 及实付金额。
2. 核对退款金额是否超过原单实付金额。
3. 超过 500 元的退款必须走人工审批并附上破损或取消凭证摘要。
```

### 字段校验与安全硬限制（`SkillMarkdownParser`）

| 规则 / 字段 | 约束说明 |
| --- | --- |
| `name`（必填） | 长度 `1..64`，仅允许小写字母、数字和连字符：`^[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `description`（必填） | 非空字符串，trim 后 `<= 1,024` 字符 |
| `tags`（可选） | 非空字符串数组（未知扩展 YAML 键会被安全忽略，重复键与 YAML 别名一律拒绝） |
| `disable-model-invocation`（可选） | 严格布尔值，默认 `false`。设为 `true` 时，该技能**不会出现在 `<available_skills>` 目录中，且 `read_skill` 会拒绝模型读取**（适合仅限管理端或人工触发的内部规范） |
| 文件与 YAML 防炸弹上限 | 单文件严格 UTF-8 `<= 1 MiB`、正文 `<= 1,000,000` 字符、YAML Token `<= 2,048`、对象字段 `<= 128`、数组元素 `<= 256`、标量 `<= 16 KiB`、嵌套深度 `<= 20` |

## 2. 单租户挂载与三大内置源（`ja-agent-skills`）

### 引入依赖

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills</artifactId>
  <version>1.0.0</version>
</dependency>
```

### 组合多个 `SkillSource`（按优先级覆盖）

`SkillCatalog` 支持同时挂载多个 `SkillSource`，按 `priority()` **降序**排序（高优先级覆盖同名低优先级技能，冲突与异常自动记录到 `catalog.diagnostics()` 中，可通过 `SkillDiagnostic` 检查 `WARN` / `ERROR`）：

| 内置 `SkillSource` | 常用构造函数 | 特性与安全保障 |
| --- | --- | --- |
| `FileSystemSkillSource` | `new FileSystemSkillSource("fs", Path.of("skills"))` 或 `(sourceId, path, priority)` | 扫描根 `.md` 及递归子目录（遇到含 `SKILL.md` 的目录即视为技能边界不再下钻）；严格执行 `toRealPath` 根目录防逃逸、`NOFOLLOW_LINKS`、file-key 二次复核与环路检测 |
| `ClasspathSkillSource` | `new ClasspathSkillSource("cp", "skills", "order-refund-sop", "sql-review")` | 打包在 JAR 内时显式传入技能名列表（依次探测 `<prefix>/<name>/SKILL.md` 与 `<prefix>/<name>.md`）；本地目录运行时传空列表可自动扫描 |
| `InMemorySkillSource` | `new InMemorySkillSource("mem", skillDoc1, skillDoc2)` | 测试或动态内存拼装，支持流式 `.register(SkillDocument)` |

```java
import io.github.kongweiguang.ja.agent.skills.SkillCatalog;
import io.github.kongweiguang.ja.agent.skills.SkillsExtension;
import io.github.kongweiguang.ja.agent.skills.source.ClasspathSkillSource;
import io.github.kongweiguang.ja.agent.skills.source.FileSystemSkillSource;
import java.nio.file.Path;

// 高优先级本地覆盖（priority=100）+ 低优先级内置默认技能（priority=10）
SkillCatalog catalog = new SkillCatalog(
        new FileSystemSkillSource("local-override", Path.of("/etc/ja/skills"), 100),
        new ClasspathSkillSource("builtin", "skills", 10, "order-refund-sop", "incident-triage"));

SkillsExtension skills = new SkillsExtension(catalog);

AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(skills)
        .build();

// 运行期更新磁盘文件后，可无锁原子热重载（volatile 不可变 Map 替换）
skills.reload();
```

::: tip `read_skill` 内置保护
`SkillsExtension` 会自动向模型注册 `read_skill` 工具（`readOnly = true`、`concurrencySafe = true`、**`prunable = false`**——这样 Tier-1 上下文裁剪不会轻易把刚读进来的关键 SOP 正文裁掉！）。
:::

## 3. 多租户动态隔离：`SkillsExtension.scoped(...)`

在多租户 SaaS 中，不同租户拥有各自独立的业务规则和私有技能。如果把所有技能写进全局静态 `PromptSection`，就会造成严重的跨租户提示词泄漏！

Ja 1.0 提供 **`SkillsExtension.scoped(SkillCatalogResolver)`**：
- **全局静态 `PromptSection` 保持为空**，零跨租户泄漏；
- 每轮推理前，通过 `ContextContributor` 按 `TurnContext.sessionKey()` 动态解析该租户专属 `SkillCatalog`，只注入当前租户可见的 `<available_skills>`；
- 当模型调用 `read_skill(name)` 时，`ReadSkillTool` 再次按 `ToolCallContext.sessionKey()` 解析同一作用域并二次复核目标技能存在且允许模型调用（解析器返回 `null` 时直接 fail-closed 拒绝）。

```java
import io.github.kongweiguang.ja.agent.skills.SkillCatalog;
import io.github.kongweiguang.ja.agent.skills.SkillCatalogResolver;
import io.github.kongweiguang.ja.agent.skills.SkillScope;
import io.github.kongweiguang.ja.agent.skills.SkillsExtension;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillSource;
import io.github.kongweiguang.ja.agent.skills.source.ClasspathSkillSource;
import java.util.concurrent.ConcurrentHashMap;

var sharedBuiltin = new ClasspathSkillSource("builtin", "skills", 0, "general-guide");
var catalogCache = new ConcurrentHashMap<String, SkillCatalog>();

SkillCatalogResolver resolver = sessionKey -> catalogCache.computeIfAbsent(
        sessionKey.tenantId(),
        tenantId -> new SkillCatalog(
                // 当前租户数据库私有技能（高优先级 100）+ 公共内置技能（优先级 0）
                new JdbcSkillSource(dataSource, SkillScope.forTenant(tenantId), 100),
                sharedBuiltin));

SkillsExtension scopedSkills = SkillsExtension.scoped(resolver);
```

## 4. JDBC 技能库（`ja-agent-skills-jdbc`）

如果你的技能需要通过后台管理页面动态增删改，且希望多副本共享同一份数据库技能库，直接引入独立扩展 **`ja-agent-skills-jdbc`**。它仅依赖 `ja-agent-skills` 与 JDK `javax.sql.DataSource`，**完全独立于 `ja-agent-store-jdbc`**（即使你的会话不走 JDBC，也可以单独用数据库管理 Skills）。

### 引入依赖

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills-jdbc</artifactId>
  <version>1.0.0</version>
</dependency>
```

### 单表 `ja_skill` 结构（H2 / PostgreSQL 16 / MySQL 8.4）

调用 `JdbcSkillSchema.install(dataSource)` 即可幂等建表并校验全部 7 列、复合主键及 MySQL `utf8mb4_0900_bin`（`NO PAD`）排序规则：

```sql
CREATE TABLE IF NOT EXISTS ja_skill (
    tenant_id                VARCHAR(128)  NOT NULL,
    namespace                VARCHAR(128)  NOT NULL,
    name                     VARCHAR(64)   NOT NULL,
    description              VARCHAR(1024) NOT NULL,
    body                     TEXT          NOT NULL, -- MySQL 为 LONGTEXT
    disable_model_invocation BOOLEAN       NOT NULL DEFAULT FALSE,
    updated_at               TIMESTAMP     NOT NULL,
    PRIMARY KEY (tenant_id, namespace, name)
);
```

### 读写分离：`JdbcSkillSource` vs `JdbcSkillWriter`

为了保证 Agent 运行时最小权限，读写接口物理分离：
- **运行时只读（`JdbcSkillSource`）**：`list()` 仅查询 `name, description, disable_model_invocation`（**不把大段 `body` 加载进 JVM 堆内存**），`load(name)` 按需按 `(tenant_id, namespace, name)` 读取正文，内置 15 秒查询超时。
- **管理端写入（`JdbcSkillWriter`）**：提供 `save(SkillDocument)`（按方言使用原生原子 Upsert：`ON CONFLICT` / `ON DUPLICATE KEY UPDATE` / `MERGE INTO`，自动重试并发死锁冲突最多 3 次）与 `delete(String name)`。

```java
import io.github.kongweiguang.ja.agent.skills.SkillDescriptor;
import io.github.kongweiguang.ja.agent.skills.SkillDocument;
import io.github.kongweiguang.ja.agent.skills.SkillScope;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillSchema;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillSource;
import io.github.kongweiguang.ja.agent.skills.jdbc.JdbcSkillWriter;
import java.util.List;

// 1. 初始化单表 ja_skill
JdbcSkillSchema.install(dataSource);

// 2. 管理后台写入租户技能
SkillScope scope = SkillScope.of("tenant-acme", "finance");
JdbcSkillWriter writer = new JdbcSkillWriter(dataSource, scope);
writer.save(new SkillDocument(
        new SkillDescriptor("refund-sop", "财务退款核验规范", "admin", List.of(), false, null),
        "# 退款规范\n1. 先查订单状态...\n2. 超过 500 元需复核..."));

// 3. 运行时只读消费
JdbcSkillSource source = new JdbcSkillSource(dataSource, scope);
```
