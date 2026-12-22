<!-- @author kongweiguang -->

# JDBC session store

`ja-agent-store-jdbc:0.3.0` implements Ja's session and approval storage ports for PostgreSQL 16, MySQL 8.4, and H2. `JdbcSessionSchema.install(dataSource)` installs missing tables and indexes idempotently, then verifies the schema.

## Seven tables

| Table | Purpose |
| --- | --- |
| `ja_session` | Session header, version, and tip |
| `ja_session_entry` | Append-only tree entries |
| `ja_session_operation` | Idempotency operation key to run binding |
| `ja_session_run` | Run state, owner/generation/lease, and result metadata |
| `ja_approval_batch` | Frozen batch, continuation, policy revision, and claim lease |
| `ja_approval_request` | Per-tool request, decision, operator, and expiry |
| `ja_session_attachment` | Tenant-scoped attachment metadata and bytes |

Primary and foreign keys include `(tenant_id, user_id)`, preventing identifier collisions across tenant partitions.

## Dialect-specific large columns

| Database | Binary attachment type | Large JSON type | Key setting |
| --- | --- | --- | --- |
| PostgreSQL | `BYTEA` | `TEXT` | Composite tenant/user keys |
| MySQL 8.4 | `LONGBLOB` | `LONGTEXT` | `utf8mb4_0900_bin` with NO PAD semantics |
| H2 | `BLOB` | `CLOB` | H2 PostgreSQL mode uses `BINARY LARGE OBJECT` |

The verifier checks required columns, keys, foreign keys, indexes, and large-column capacity. Supply and tune the `DataSource` in the application; Ja does not create a production connection pool.

::: warning Integration database
The external JDBC integration test recreates all seven `ja_*` tables. Run it only on a disposable database with reset explicitly enabled.
:::

[Session tree and CAS](/en/core/runtime-and-loop) · [Production guide](/en/reference/production-guide)
