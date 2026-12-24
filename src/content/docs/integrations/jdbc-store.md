---
title: JDBC 持久化（ja-schema-version + 10 表）
description: 使用 JdbcAgentStore 接入 PostgreSQL 16、MySQL 8.4 (utf8mb4_0900_bin) 与 H2，包含 ja_schema_version、ddlScript(JdbcDialect) 与预升级注意事项。
---

<!-- @author kongweiguang -->

当你的 Agent 需要**多副本高可用部署、跨节点审批恢复、崩溃自动接管、全链路合规审计**或**海量多租户并发会话**时，应将存储后端切换为 **`JdbcAgentStore`**。

## 1. 引入依赖与快速装配

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-store-jdbc</artifactId>
  <version>0.3.3</version>
</dependency>
```

```java
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentSchema;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentStore;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcDialect;

// 1. 导出 Flyway/Liquibase DDL 脚本（注意使用 JdbcDialect！）
String ddl = JdbcAgentSchema.ddlScript(JdbcDialect.POSTGRESQL);

// 2. 启动时幂等建表与校验（生产无 DDL 权限账号改用 verify(dataSource)）
JdbcAgentSchema.install(dataSource);
JdbcAgentStore store = new JdbcAgentStore(dataSource);
```

:::tip[方言枚举区别（防错提醒）]
`JdbcAgentSchema.ddlScript(...)` 接收 **`JdbcDialect`**；而 `ja-agent-skills-jdbc` 中的 `JdbcSkillSchema.ddlScript(...)` 接收 **`JdbcSkillSchema.Dialect`**。
:::

## 2. Schema 版本表 + 10 张 `ja_*` 核心表

Ja 0.3.3 新增统一版本表 **`ja_schema_version`**（`component = 'agent-store'`，`schema_version = 1`），以及 10 张全部以 `(tenant_id, user_id, session_id)` 为复合主键/外键前缀的存储表（级联 `ON DELETE CASCADE`）：

| # | 表名 | 核心职责 |
| --- | --- | --- |
| 0 | `ja_schema_version` | 组件 Schema 版本跟踪（`component='agent-store'`, `schema_version=1`） |
| 1 | `ja_session` | 会话头信息、`version` CAS、`tip_entry_id`、`active_run_id` |
| 2 | `ja_entry` | 只追加树形会话节点（`parent_id`, `revision`, `entry_kind`） |
| 3 | `ja_attachment` | 多模态二进制附件（`BYTEA` / `LONGBLOB` / `BLOB`） |
| 4 | `ja_operation` | 请求幂等键与指纹绑定 |
| 5 | `ja_run` | 运行状态机、租约围栏、子运行血缘、Profile 快照与账本 |
| 6 | `ja_checkpoint` | 每运行最新单行检查点 |
| 7 | `ja_tool_intent` | 工具意图与结果账本（`execution_key` 唯一） |
| 8 | `ja_suspension` | 统一挂起批主表 |
| 9 | `ja_suspension_item` | 挂起子项请求、决策与超时 |
| 10 | `ja_run_event` | 里程碑事件持久化日志（绝不存高频 Token 增量） |

## 3. 数据库方言与 MySQL 排序规则强校验

| 数据库 | CI 实测版本 | 大 JSON 列 | 二进制附件列 | 关键要求 |
| --- | --- | --- | --- | --- |
| PostgreSQL | **16** | `TEXT`（兼容 `jsonb`） | `BYTEA` | 推荐作为生产首选 |
| MySQL | **8.4** | `LONGTEXT` | `LONGBLOB` | **强制 `utf8mb4_0900_bin`（`NO PAD`）** |
| H2 | **2.3** | `CLOB` | `BLOB` | 适合本地开发与内存测试 |

## 4. 升级与启动行为提醒

:::caution[Pre-1.0 `ja_run.first_entry_id` 升级迁移]
若从早期 1.0 预发布表升级，原先 `ja_run.first_entry_id` 若为 `NOT NULL`，请先执行以下迁移再调用 `JdbcAgentSchema.verify(dataSource)`（纯记账无条目运行允许 `first_entry_id` 为空）：
- **PostgreSQL / H2**: `ALTER TABLE ja_run ALTER COLUMN first_entry_id DROP NOT NULL;`
- **MySQL 8.4**: `ALTER TABLE ja_run MODIFY COLUMN first_entry_id VARCHAR(128) NULL;`
:::

- 启动时 `AgentRuntime` 会执行 `reconcileOpenChildWaits()`（分页扫描 `store.listAllSessions(128, offset)` 检查 `SUSPENDED` 运行），**即使 `autoRecovery = false` 也会执行**。
- 若检测到 `0.3.0–0.3.2` 旧表（如 `ja_session_entry`），`install()` 与 `verify()` 会显式拒绝启动避免静默误读写。
