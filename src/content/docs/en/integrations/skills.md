---
title: Skills & JDBC Skills
description: Author valid SKILL.md files from scratch, organize directories, configure priority overrides and multi-tenant SkillScope isolation, and persist skills in ja-agent-skills-jdbc.
---

<!-- @author kongweiguang -->

Ja borrows Pi's **progressive lazy-loading Skills** pattern: do not stuff every SOP and policy document into `systemPrompt`! Only the compact `<available_skills>` index (capped at **`16,384` chars**) enters the prompt. When a task matches, the model invokes the built-in read-only `read_skill(name)` tool (`prunable = false`, exempt from Tier-1 pruning) to load the full `SKILL.md` body on demand.

```mermaid
flowchart LR
    A["Startup / reload()<br/>list() metadata only"] --> B["Inject compact &lt;available_skills&gt;<br/>(name + description, &lt;= 16,384 chars)"]
    B --> C["Model matches a task SOP<br/>calls read_skill(name)"]
    C --> D["load(name) reads full body on demand<br/>(prunable = false)"]
```

## 1. Authoring `SKILL.md` & Organizing Directories

### Directory Layout Rules

`FileSystemSkillSource` supports two directory layouts:

```text
skills/
├── refund-sop/                # Recommended: subdirectory per skill (SKILL.md marks a skill boundary)
│   ├── SKILL.md
│   └── examples.md            # Sibling helper files are NOT scanned as separate skills
├── release-checklist/
│   └── SKILL.md
└── quick-tone-guide.md        # Root-level *.md files are also supported
```

### Copy-Ready `SKILL.md` Example

```markdown
---
name: refund-sop
description: Standard operating procedure and risk rules for order refunds, partial refunds, and compensation.
tags:
  - order
  - refund
  - sop
disable-model-invocation: false
---

# Order Refund Standard Operating Procedure

1. Always call `query_order` first to verify order status and paid amount.
2. Refunds above 500 require finance review via human approval suspension.
3. Refunds above 10,000 must be declined and routed to offline support—never auto-refund.
```

### Frontmatter Fields & Security Limits

| Field | Required | Format & Hard Limit |
| --- | --- | --- |
| `name` | **Yes** | **ASCII lowercase kebab-case**: regex `[a-z0-9]+(?:-[a-z0-9]+)*`, max **64** chars (e.g. `refund-sop`) |
| `description` | **Yes** | Non-blank string, max **1,024** chars (injected into `<available_skills>`—explain when to use it) |
| `tags` | No | String array with non-blank elements (classification metadata only) |
| `disable-model-invocation` | No | Strict boolean (**kebab-case, NOT camelCase**), default `false`; `true` hides it from the model index |

Additional safety limits enforced by `SkillMarkdownParser` and `SkillDocument`:
- Files must open and close YAML frontmatter with standalone `---` lines;
- Max **1 MiB** UTF-8 file size (body max `1,000,000` chars);
- Strict UTF-8 decoding (invalid byte sequences rejected);
- **YAML aliases/anchors forbidden**; max depth `20`, `2,048` tokens, `128` object fields, `256` array elements, `16 KiB` scalar;
- `FileSystemSkillSource` enforces `toRealPath` containment, `NOFOLLOW_LINKS`, and cycle detection.

## 2. Built-in Sources & Single-Tenant Setup (`ja-agent-skills`)

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills</artifactId>
  <version>0.3.4</version>
</dependency>
```

| Built-in `SkillSource` | Constructor (`sourceId` required first) | Notes |
| --- | --- | --- |
| `FileSystemSkillSource` | `new FileSystemSkillSource("fs", Path.of("skills"))` | Local directory scan; optional 3rd arg `priority` |
| `ClasspathSkillSource` | `new ClasspathSkillSource("cp", "skills", "refund-sop")` | Explicit skill names required inside packaged JARs (optional `priority`) |
| `InMemorySkillSource` | `new InMemorySkillSource("mem", doc1, doc2)` | Tests or dynamic in-memory assembly |

**Multi-source priority override**: `SkillCatalog` merges sources in **descending `priority` order** (higher wins; ties keep registration order). For example, giving a tenant DB source priority `100` and a built-in classpath source `0` lets tenants override defaults cleanly:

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
skills.onSnapshotChanged(() -> System.out.println("Skills snapshot refreshed"));
```

## 3. Multi-Tenant Dynamic Isolation: `SkillsExtension.scoped(...)`

In multi-tenant SaaS, **never place tenant-private skills in a global static `PromptSection`**. Use `SkillsExtension.scoped(SkillCatalogResolver)`:
- The global static `PromptSection` remains empty (never polluting another tenant's system prompt prefix or Prompt Cache);
- Each turn resolves the caller tenant's catalog dynamically via `ContextContributor` using `TurnContext.sessionKey()`;
- `read_skill` re-checks scope via `ToolCallContext.sessionKey()` on every call (returning `null` fails closed).

## 4. JDBC Skill Store (`ja-agent-skills-jdbc`)

Completely independent of `ja-agent-store-jdbc`; depends only on `ja-agent-skills` and JDK `javax.sql.DataSource`.

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-skills-jdbc</artifactId>
  <version>0.3.4</version>
</dependency>
```

### Schema Version Table & Single Table `ja_skill`

Ja 0.3.4 adds `ja_schema_version` (`component = 'agent-skills'`, `schema_version = 1`) and single table `ja_skill` with composite `PRIMARY KEY (tenant_id, namespace, name)` (MySQL 8.4 enforces `utf8mb4_0900_bin`). Note that **`SkillScope` rejects leading/trailing whitespace and NUL characters**.

### Complete Read/Write Separation Example (Admin Writer + Multi-Tenant Runtime Reader)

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

// 1. Export DDL or install idempotently (use JdbcSkillSchema.Dialect, NOT store-jdbc's JdbcDialect!)
String skillDdl = JdbcSkillSchema.ddlScript(JdbcSkillSchema.Dialect.POSTGRESQL);
JdbcSkillSchema.install(dataSource);

// 2. Admin side: upsert a skill for tenant-acme (native atomic upsert with bounded deadlock/serialization retries)
SkillScope acmeScope = SkillScope.forTenant("tenant-acme"); // namespace="default"
JdbcSkillWriter writer = new JdbcSkillWriter(dataSource, acmeScope);
SkillDescriptor descriptor = new SkillDescriptor(
        "refund-sop",
        "Acme tenant refund and compensation SOP",
        "admin-portal",
        List.of("order", "refund"),
        false,
        "jdbc://tenant-acme/refund-sop");
writer.save(new SkillDocument(descriptor, "# Acme Refund SOP\n\nRequire manager approval above 200."));

// 3. Runtime side: read-only JdbcSkillSource (list() does not load body) + scoped isolation + built-in fallback
var builtin = new ClasspathSkillSource("builtin", "skills", 0, "refund-sop");
var catalogCache = new ConcurrentHashMap<String, SkillCatalog>();
SkillsExtension scopedSkills = SkillsExtension.scoped(sessionKey ->
        catalogCache.computeIfAbsent(
                sessionKey.tenantId(),
                tenantId -> new SkillCatalog(
                        new JdbcSkillSource(dataSource, SkillScope.forTenant(tenantId), 100),
                        builtin)));
```

> **Cache refresh tip**: after updating a tenant's skill via `JdbcSkillWriter`, call that tenant's `SkillCatalog.reload()` (or evict its cache entry) so the next turn picks up the change; in single-tenant mode `skills.reload()` triggers `onSnapshotChanged` listeners.
