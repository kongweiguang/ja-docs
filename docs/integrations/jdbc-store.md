<!-- @author kongweiguang -->

# JDBC 持久化（`ja-agent-store-jdbc`）

当你的 Agent 需要**多副本高可用部署、跨节点审批恢复、崩溃自动接管、全链路合规审计**或**海量多租户并发会话**时，应将存储后端从内置的 `InMemoryAgentStore` / `JsonlAgentStore` 切换为 **`JdbcAgentStore`**。

## 1. 三种 `AgentStore` 实现选型对比

| 实现类 | 所在模块 | 事务 CAS | 多节点共享 | 二进制附件 | 适用场景 |
| --- | --- | --- | --- | --- | --- |
| `InMemoryAgentStore` | `ja-agent-core` | 内存锁 | 否 | 内存 | 单元测试、无状态短期任务 |
| `JsonlAgentStore` | `ja-agent-core` | 文件锁 + 全量原子重写 | 否 | 本地目录 | 本地开发、单机 CLI/桌面助手 |
| **`JdbcAgentStore`** | **`ja-agent-store-jdbc`** | **关系型单事务 + 行级锁** | **是** | **`BYTEA` / `LONGBLOB` / `BLOB`** | **生产多节点、高并发多租户服务** |

## 2. 引入依赖与快速装配

`ja-agent-store-jdbc` 仅依赖 `ja-agent-core` 与 `ja-ai`，数据库驱动（PostgreSQL / MySQL / H2）与连接池（如 HikariCP）由宿主应用按需引入：

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-store-jdbc</artifactId>
  <version>1.0.0</version>
</dependency>
```

### 装配示例

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentSchema;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentStore;
import javax.sql.DataSource;

// 1. 启动时幂等建表并执行结构、外键、索引、大对象容量与排序规则全量校验
JdbcAgentSchema.install(dataSource);

// 2. 构造 JdbcAgentStore（可选传入自定义 JsonCodec 与 Clock）
JdbcAgentStore store = new JdbcAgentStore(dataSource);

// 3. 注入 AgentRuntime（在 Spring Boot / Solon 中直接声明为 @Bean AgentStore 即可）
AgentRuntime runtime = Ja.agent()
        .model(model)
        .store(store)
        .autoRecovery(true)
        .build();
```

如果生产环境由 DBA 预先通过 Flyway / Liquibase 执行建表脚本、应用账号无 DDL 权限，只需在启动检查阶段调用只读校验：

```java
boolean ok = JdbcAgentSchema.verify(dataSource);
```

## 3. 10 张 `ja_*` 核心表全解

`JdbcAgentStore` 内部由 9 个职责单一的 DAO 协调工作，**所有 10 张表的主键与外键均以 `(tenant_id, user_id, session_id)` 开头**，并级联 `ON DELETE CASCADE`，在数据库层物理隔离不同租户与用户的数据：

| # | 表名 | 核心职责 | 关键字段与约束 |
| --- | --- | --- | --- |
| 1 | `ja_session` | 会话头信息与并发写槽 | PK `(tenant_id, user_id, session_id)`；`version`（CAS 乐观锁）、`tip_entry_id`、`active_run_id`、`title`、`metadata_json`、`archived_at_ms` |
| 2 | `ja_entry` | 只追加树形会话节点 | PK `(..., entry_id)`；`parent_id`、`revision`（UK `uk_ja_entry_revision`）、`entry_kind`、`payload_json`；FK → `ja_session` |
| 3 | `ja_attachment` | 多模态二进制附件存储 | PK `(..., attachment_id)`；`entry_id`、`block_index`（UK）、`modality`、`mime_type`、`file_name`、`size_bytes`、`sha256`、`content_data`；FK → `ja_entry` |
| 4 | `ja_operation` | 请求幂等键绑定表 | PK `(..., operation_key)`；`request_fingerprint`、`run_id`；FK → `ja_session` |
| 5 | `ja_run` | 运行生命周期与租约围栏 | PK `(..., run_id)`；`run_state`、`execution_phase`、`run_revision`、`owner_id`、`generation`、`lease_until_ms`、子运行血缘（`parent_session_id` / `parent_run_id` / `subrun_depth`）、`profile_json`、`accounting_json`、`terminal_result_json`；FK → `ja_session` |
| 6 | `ja_checkpoint` | 每次运行最新单行检查点 | PK `(..., run_id)`；`revision`、`expected_tip_entry_id`、`turn_index`、`assistant_entry_id`、`batch_id`、`payload_json`；FK → `ja_run` |
| 7 | `ja_tool_intent` | 统一工具意图与执行结果账本 | PK `(..., run_id, batch_id, call_index)`；`tool_call_id`、`tool_name`、`execution_key`（UK）、`intent_state`、`attempt`、`generation`、`arguments_json`、`tool_fingerprint`、`replay_policy`、`result_json`、`resolution_actor`、`resolution_reason`；FK → `ja_run` |
| 8 | `ja_suspension` | 统一挂起批主表 | PK `(..., run_id, batch_id)`；`revision`、`suspension_state`、`ready_at_ms`；FK → `ja_run` |
| 9 | `ja_suspension_item` | 挂起子项请求、决策与超时 | PK `(..., run_id, batch_id, item_id)`；`ordinal`（UK）、`intent_id`、`item_kind`、`item_state`、`expires_at_ms`、`request_json`、`answer_json`、`actor`、`operation_key`（UK）；FK → `ja_suspension` |
| 10 | `ja_run_event` | 里程碑事件持久化日志 | PK `(..., run_id, event_cursor)`；`event_type`、`entry_id`、`payload_json`（**绝不存 Token 增量**）；FK → `ja_run` |

## 4. 支持的数据库方言与 MySQL 排序规则强校验

`ja-agent-store-jdbc` 针对三种数据库完成自动方言识别并在 CI 中对真实容器执行完整集成测试：

| 数据库 | CI 实测版本 | 大 JSON 列类型 | 二进制附件列类型 | 特别注意事项 |
| --- | --- | --- | --- | --- |
| **PostgreSQL** | **PostgreSQL 16** | `TEXT`（校验兼容 `jsonb`） | `BYTEA` | 开箱即用，推荐作为生产首选 |
| **MySQL** | **MySQL 8.4** | `LONGTEXT` | `LONGBLOB` | **强制要求 `utf8mb4_0900_bin`（`NO PAD`）** |
| **H2** | **H2 2.3** | `CLOB` | `BLOB`（PG 兼容模式支持 `BINARY LARGE OBJECT`） | 适合本地开发与内存集成测试 |

### 为什么 MySQL 强制要求 `utf8mb4_0900_bin`？

传统的 `utf8mb4_general_ci` 或 `utf8mb4_bin` 属于 `PAD SPACE` 排序规则：在 MySQL 中，`'tenant-a'` 与 `'tenant-a '` 会被视作相等或忽略大小写，这在多租户 `SessionKey`、幂等键 `operation_key` 与 `entry_id` 场景下可能引发**租户隔离绕过或主键冲突**。

因此 `JdbcAgentSchema` 在 MySQL 8.4 上：
1. 建表时自动为全部 10 张表指定 `DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin`；
2. `verify()` 会查询 `INFORMATION_SCHEMA.COLUMNS` 与 `INFORMATION_SCHEMA.COLLATIONS`，强制校验全部标识列满足 `COLLATION_NAME = 'utf8mb4_0900_bin'` 且 `PAD_ATTRIBUTE = 'NO PAD'`；
3. 所有复合索引键长均严格控制在 InnoDB `utf8mb4` 3072 字节上限内，且大对象列容量必须 `>= 10 MiB`（`AttachmentLimits.DEFAULT_MAX_FILE_BYTES`）。

## 5. 并发事务、防死锁与 0.3.x 零兼容说明

- **严格加锁顺序**：所有 `RunCommit` 与会话变更均在单个数据库事务内按 **`Session → Run → Checkpoint → Intent/Suspension → Journal`** 顺序加锁；子任务准入（`admitChildRun`）按规范 `SessionKey` 字典序加锁，彻底消除高并发下的交叉死锁。
- **增量查询**：`JdbcAgentStore` 借助 `RunTransitionRules` 做纯状态规则校验，常规提交与读取均走按行索引增量查询，绝不强行把整棵 `SessionTree` 加载到 JVM 堆内存中。

::: warning 从 `0.3.x` 升级的破坏性变更提醒
Ja 1.0.0 是一次零历史兼容的架构重构，表结构从 `0.3.x` 的 6 张旧表升级为 10 张统一新表。如果目标数据库中仍存在旧表（`ja_session_entry`、`ja_session_operation`、`ja_session_run`、`ja_approval_batch`、`ja_approval_request`、`ja_session_attachment`），`JdbcAgentSchema.install()` 与 `verify()` 会立即抛出 `SessionStorageException` 拒绝启动，避免静默读写错表。升级前请先清理或迁移旧库实例。
:::
