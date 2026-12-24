---
title: JDBC AgentStore
description: Multi-tenant PostgreSQL 16, MySQL 8.4 (utf8mb4_0900_bin), and H2 persistence with ja_schema_version and ddlScript(JdbcDialect).
---

<!-- @author kongweiguang -->

```java
String ddl = JdbcAgentSchema.ddlScript(JdbcDialect.POSTGRESQL); // uses JdbcDialect
JdbcAgentSchema.install(dataSource);
JdbcAgentStore store = new JdbcAgentStore(dataSource);
```

- **Schema**: `ja_schema_version` (`component='agent-store'`, `schema_version=1`) + 10 tables partitioned by `(tenant_id, user_id, session_id)` with `ON DELETE CASCADE`.
- **MySQL 8.4**: Requires `utf8mb4_0900_bin` (`NO PAD`) collation.
- **Pre-1.0 upgrade**: If upgrading a table where `ja_run.first_entry_id` was `NOT NULL`, run `ALTER TABLE ja_run ALTER COLUMN first_entry_id DROP NOT NULL` (PG/H2) or `ALTER TABLE ja_run MODIFY COLUMN first_entry_id VARCHAR(128) NULL` (MySQL) before calling `JdbcAgentSchema.verify(dataSource)`.
- **Startup scan**: `AgentRuntime` calls `reconcileOpenChildWaits()` on startup even when `autoRecovery = false`.
