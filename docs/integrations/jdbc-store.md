<!-- @author kongweiguang -->

# JDBC 持久化

`ja-agent-store-jdbc:0.3.0` 为核心 SessionStore 和审批端口提供关系数据库适配器，支持 PostgreSQL 16、MySQL 8.4 与 H2。`JdbcSessionSchema.install(DataSource)` 可重复调用；会创建缺失的表、索引并核对 schema。

## 集成

```java
JdbcSessionSchema.install(dataSource);
JdbcSessionStore store = new JdbcSessionStore(dataSource);

try (AgentRuntime runtime = Ja.agent()
        .model(ModelRef.openAi("gpt-4.1-mini"))
        .sessionStore(store)
        .build()) {
    SessionKey key = new SessionKey("tenant-acme", "user-42", "session-001");
    AgentSession session = runtime.openSession(key);
    AgentRun run = session.prompt("Summarize our latest release.");
}
```

为 `DataSource` 单独配置连接池、TLS、健康检查和关闭策略。Ja 不替应用创建生产数据库连接池。

## 七张表

| 表 | 内容 |
| --- | --- |
| `ja_session` | 会话头、版本与 tip |
| `ja_session_entry` | 追加式树条目和 payload |
| `ja_session_operation` | operationKey 到 run 的幂等绑定 |
| `ja_session_run` | run 状态、执行 owner / generation / lease 与结果元数据 |
| `ja_approval_batch` | 冻结批次、continuation、revision、并发认领 |
| `ja_approval_request` | 单个工具请求、决定、操作者和过期时间 |
| `ja_session_attachment` | 租户作用域的附件元数据与二进制内容 |

每张表的主键包含 `(tenant_id, user_id)`；关联外键也沿用这两个分区列。会话、entry、run、审批、幂等键和 attachment id 因而不会跨租户碰撞。

## 方言与大对象列

| 数据库 | 附件列 | 大 JSON 列 | 关键语义 |
| --- | --- | --- | --- |
| PostgreSQL | `BYTEA` | `TEXT` | tenant/user 复合键 |
| MySQL 8.4 | `LONGBLOB` | `LONGTEXT` | `utf8mb4_0900_bin`，NO PAD 比较语义 |
| H2 | `BLOB` | `CLOB` | PostgreSQL compatibility mode 使用 `BINARY LARGE OBJECT` |

MySQL 的 `utf8mb4_0900_bin` 避免把末尾空格不同的 Java 标识符比较成相同值。schema verifier 会检查必需列、主外键、索引和大对象列容量。

## 上线验证

1. 使用与生产相同的数据库主版本、collation、连接参数和迁移权限运行验证。
2. 在 disposable 数据库验证升级与恢复。外部 JDBC integration test 会重建七张 `ja_*` 表，不能指向共享或生产数据库。
3. 核对租户复合键、唯一 operation key、run lease 与 approval claim 行为。
4. 监测连接池等待、事务耗时、索引使用和附件增长；制定备份、保留和删除流程。

[会话树和 CAS](/core/sessions-and-tree) · [上生产指南](/reference/production-guide)
