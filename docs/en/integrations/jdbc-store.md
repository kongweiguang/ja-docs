<!-- @author kongweiguang -->

# JDBC AgentStore (`ja-agent-store-jdbc`)

`JdbcAgentStore` provides transactional multi-node persistence across **PostgreSQL 16**, **MySQL 8.4**, and **H2**.

```java
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentSchema;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentStore;

JdbcAgentSchema.install(dataSource); // Idempotent DDL + full schema & collation verification
JdbcAgentStore store = new JdbcAgentStore(dataSource);
```

## 10-Table Relational Schema

Every table starts its composite primary and foreign keys with `(tenant_id, user_id, session_id)` and uses `ON DELETE CASCADE`:
1. `ja_session` — session metadata, CAS `version`, `tip_entry_id`, `active_run_id`
2. `ja_entry` — append-only tree entries
3. `ja_attachment` — tenant-scoped binary attachments (`BYTEA` / `LONGBLOB` / `BLOB`, `>= 10 MiB`)
4. `ja_operation` — request idempotency bindings (`operation_key`)
5. `ja_run` — run lifecycle, `ExecutionFence` (`owner_id`, `generation`, `lease_until_ms`), sub-run lineage
6. `ja_checkpoint` — latest execution checkpoint per run
7. `ja_tool_intent` — unified durable tool intent & outcome ledger
8. `ja_suspension` — unified suspension batch header
9. `ja_suspension_item` — suspension requests, answers, expiry & idempotency
10. `ja_run_event` — milestone-only durable event journal (never stores token deltas)

## MySQL 8.4 `utf8mb4_0900_bin` Requirement

All MySQL identity columns enforce `COLLATION_NAME = 'utf8mb4_0900_bin'` and `PAD_ATTRIBUTE = 'NO PAD'` to prevent trailing-space tenant/key collisions. `JdbcAgentSchema.install()` and `verify()` fail fast if legacy `0.3.x` tables are detected.
