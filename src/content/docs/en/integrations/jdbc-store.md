---
title: JDBC AgentStore (10 Tables)
description: Use JdbcAgentStore with PostgreSQL 16, MySQL 8.4 (utf8mb4_0900_bin), and H2—covering ja_schema_version, ddlScript(JdbcDialect), and pre-1.0 upgrade notes.
---

<!-- @author kongweiguang -->

Switch to **`JdbcAgentStore`** when your agent requires **multi-replica HA deployment, cross-node approval resume, automated crash takeover, full compliance auditing**, or **high-concurrency multi-tenant sessions**.

## 1. Dependencies & Quick Setup

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-store-jdbc</artifactId>
  <version>0.3.4</version>
</dependency>
```

```java
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentSchema;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentStore;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcDialect;

// 1. Export Flyway/Liquibase DDL script (note JdbcDialect!)
String ddl = JdbcAgentSchema.ddlScript(JdbcDialect.POSTGRESQL);

// 2. Idempotent install & verify (use verify(dataSource) in prod when app lacks DDL privileges)
JdbcAgentSchema.install(dataSource);
JdbcAgentStore store = new JdbcAgentStore(dataSource);
```

:::tip[Dialect enum distinction]
`JdbcAgentSchema.ddlScript(...)` takes **`JdbcDialect`**; `ja-agent-skills-jdbc`'s `JdbcSkillSchema.ddlScript(...)` takes **`JdbcSkillSchema.Dialect`**.
:::

## 2. Schema Version Table + 10 `ja_*` Core Tables

Ja 0.3.4 adds **`ja_schema_version`** (`component = 'agent-store'`, `schema_version = 1`) plus 10 tables partitioned by composite key prefix `(tenant_id, user_id, session_id)` with `ON DELETE CASCADE`:

| # | Table | Responsibility |
| --- | --- | --- |
| 0 | `ja_schema_version` | Component schema version tracking (`component='agent-store'`, `schema_version=1`) |
| 1 | `ja_session` | Session header, CAS `version`, `tip_entry_id`, `active_run_id` |
| 2 | `ja_entry` | Append-only tree session entries (`parent_id`, `revision`, `entry_kind`) |
| 3 | `ja_attachment` | Multimodal binary payloads (`BYTEA` / `LONGBLOB` / `BLOB`) |
| 4 | `ja_operation` | Idempotency keys and request fingerprint binding |
| 5 | `ja_run` | Run state machine, lease fence, sub-run lineage, Profile snapshot, accounting ledger |
| 6 | `ja_checkpoint` | Latest single-row checkpoint per run |
| 7 | `ja_tool_intent` | Tool intent and outcome ledger (`execution_key` unique) |
| 8 | `ja_suspension` | Unified suspension batch header |
| 9 | `ja_suspension_item` | Suspension item request, decision, and expiry |
| 10 | `ja_run_event` | Persisted milestone journal (never stores high-frequency token deltas) |

## 3. Database Dialects & MySQL Collation Enforcement

| Database | CI-Tested Version | Large JSON Column | Binary Column | Key Requirement |
| --- | --- | --- | --- | --- |
| PostgreSQL | **16** | `TEXT` (compatible with `jsonb`) | `BYTEA` | Recommended primary production DB |
| MySQL | **8.4** | `LONGTEXT` | `LONGBLOB` | **Enforces `utf8mb4_0900_bin` (`NO PAD`)** |
| H2 | **2.3** | `CLOB` | `BLOB` | Ideal for local dev and in-memory tests |

## 4. Upgrade & Startup Notes

:::caution[Pre-1.0 `ja_run.first_entry_id` migration]
When upgrading a pre-1.0 table where `ja_run.first_entry_id` was `NOT NULL`, run the following before `JdbcAgentSchema.verify(dataSource)` (entryless accounting runs leave `first_entry_id` null):
- **PostgreSQL / H2**: `ALTER TABLE ja_run ALTER COLUMN first_entry_id DROP NOT NULL;`
- **MySQL 8.4**: `ALTER TABLE ja_run MODIFY COLUMN first_entry_id VARCHAR(128) NULL;`
:::

- At startup `AgentRuntime` invokes `reconcileOpenChildWaits()` (paging `store.listAllSessions(128, offset)` to inspect `SUSPENDED` runs) **even when `autoRecovery = false`**.
- If legacy `0.3.0–0.3.2` tables (such as `ja_session_entry`) are detected, `install()` and `verify()` fail fast rather than silently misreading data.
