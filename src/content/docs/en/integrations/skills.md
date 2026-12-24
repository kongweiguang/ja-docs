---
title: Skills & JDBC Skills
description: Lazy SKILL.md catalogs, multi-tenant SkillsExtension.scoped(...), onSnapshotChanged hooks, and ja-agent-skills-jdbc.
---

<!-- @author kongweiguang -->

```java
// Single-tenant filesystem source (sourceId is required)
SkillsExtension skills = new SkillsExtension(new FileSystemSkillSource("fs", Path.of("skills")));
skills.onSnapshotChanged(() -> log.info("Skills catalog refreshed"));

// JDBC Skills (independent of ja-agent-store-jdbc; uses JdbcSkillSchema.Dialect!)
String ddl = JdbcSkillSchema.ddlScript(JdbcSkillSchema.Dialect.POSTGRESQL);
JdbcSkillSchema.install(dataSource);
SkillScope scope = new SkillScope("tenant-acme", "default");
JdbcSkillSource source = new JdbcSkillSource(dataSource, scope);
JdbcSkillWriter writer = new JdbcSkillWriter(dataSource, scope);
```

- For multi-tenant SaaS, always use **`SkillsExtension.scoped(SkillCatalogResolver)`** so the global static prompt stays empty and `read_skill` re-checks tenant scope on every call.
- `ja_schema_version` tracks `component='agent-skills'`, `schema_version=1` alongside single table `ja_skill`.
