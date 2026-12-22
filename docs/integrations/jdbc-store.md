<!-- @author kongweiguang -->

# JDBC 持久化

开发时用内存或 `JsonlSessionStore` 很方便；一旦多实例部署、要支持审批挂起跨重启恢复和审计查询，就换成 `ja-agent-store-jdbc`。它支持 **PostgreSQL 16**、**MySQL 8.4** 与 **H2**。

## 1. 添加依赖

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-store-jdbc</artifactId>
  <version>0.3.1</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-store-jdbc:0.3.1")
}
```

:::

数据库驱动和连接池（如 HikariCP、PostgreSQL JDBC Driver 或 MySQL Connector/J）由业务应用自行引入和管理。

## 2. 建表并接入运行时

`JdbcSessionSchema.install(dataSource)` 是幂等的：会自动创建缺失的表和索引，并核对 schema 完整性：

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.session.SessionKey;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;
import io.github.kongweiguang.ja.store.jdbc.JdbcSessionSchema;
import io.github.kongweiguang.ja.store.jdbc.JdbcSessionStore;
import javax.sql.DataSource;

JdbcSessionSchema.install(dataSource);
JdbcSessionStore store = new JdbcSessionStore(dataSource);

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .sessionStore(store)
        .build()) {
    SessionKey key = new SessionKey("tenant-acme", "user-42", "session-001");
    var result = runtime.openSession(key)
            .prompt("帮我总结上一次部署记录。")
            .result().toCompletableFuture().join();
    System.out.println(result.finalMessage().text());
}
```

在 Spring Boot 或 Solon 中，只需注册一个类型为 `SessionStore` 的 `@Bean`，Starter 就会自动用它替换默认的内存存储。

## 3. 七张表结构

| 表名 | 存什么 |
| --- | --- |
| `ja_session` | 会话头信息、版本号与当前 tip |
| `ja_session_entry` | 只追加的树节点与消息 payload |
| `ja_session_operation` | `operationKey` 到 `runId` 的幂等绑定 |
| `ja_session_run` | 运行状态、执行 owner / lease 与结果元数据 |
| `ja_approval_batch` | 冻结审批批、continuation、策略版本与并发认领 |
| `ja_approval_request` | 单个工具审批请求、决策、操作者与过期时间 |
| `ja_session_attachment` | 租户隔离的附件元数据与二进制内容 |

每张表的主键和外键都带有 `(tenant_id, user_id)` 复合分区列，从存储层杜绝跨租户碰撞。

## 4. 数据库方言差异

| 数据库 | 附件列 | 大 JSON 列 | 注意事项 |
| --- | --- | --- | --- |
| PostgreSQL 16 | `BYTEA` | `TEXT` | 复合租户主键 |
| MySQL 8.4 | `LONGBLOB` | `LONGTEXT` | 使用 `utf8mb4_0900_bin`，避免末尾空格被比较为相等 |
| H2 | `BLOB` | `CLOB` | PostgreSQL 兼容模式使用 `BINARY LARGE OBJECT` |

::: warning 测试数据库隔离
运行 `ExternalJdbcDatabaseIT` 时会在每条用例前删除并重建全部 7 张 `ja_*` 表，务必只指向可随时销毁的测试库，并显式传入 `-Dja.jdbc.it.allowReset=true`。
:::

[会话树与 CAS](/core/sessions-and-tree) · [HITL 审批](/core/hitl-approval) · [上生产指南](/reference/production-guide)
