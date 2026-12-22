<!-- @author kongweiguang -->

# 上生产指南

上线前对照这份清单过一遍，能避开绝大多数多租户、安全、连接和恢复方面的问题。

## 1. 多租户与密钥管理

- 每个请求都先在服务端完成鉴权，再构造 `new SessionKey(tenantId, userId, sessionId)`；不要直接信任客户端传来的 `tenantId` 或 `sessionId`。
- 用户触发的写操作带上稳定的 `operationKey`（例如请求 ID 或幂等键），防止网络超时重试导致重复执行工具。
- 生产环境不要在配置文件里明文写 `ja.agent.model.api-key`；保留 `credential-id`，并注册自己的 `CredentialResolver` 对接 Secret Manager / Vault / KMS。
- 在 `ToolGuardrail` 和业务 Service 层同时校验租户权限与业务约束，不要把安全寄托在提示词或 JSON Schema 上。

## 2. 运行时与 SSE 生命周期

- **应用级单例 `AgentRuntime`**，随应用退出关闭；不要每条请求创建和销毁线程池。
- **`AgentSseBridge` 断连不中止任务**：前端断开或超时只释放当前连接，客户端携带 `Last-Event-ID` 和 `X-Ja-Stream-Epoch` 重连即可续传。
- 合理设置 `ja.agent.shutdown-timeout`（默认 `5s`），与 HTTP 服务器、长工具和数据库连接池的优雅停机超时保持一致。

## 3. 数据库与恢复

- 生产多实例请使用 `ja-agent-store-jdbc`（PostgreSQL 16 或 MySQL 8.4），不要依赖进程内存或单机 JSONL。
- 在与生产同版本、同 collation（MySQL 使用 `utf8mb4_0900_bin`）的预发库验证 `JdbcSessionSchema.install(dataSource)` 与审批等待中的重启恢复。
- 外部 JDBC 集成测试（`ExternalJdbcDatabaseIT`）会重建全部 7 张 `ja_*` 表，严禁指向共享或生产库。
- 为 `ja_session_attachment` 规划保留与清理策略，并确认备份覆盖大对象列。

## 4. 质量门禁与观测

- 发版前至少运行 `mvnw clean verify`，确认单元/回归测试、Checkstyle、SpotBugs、Enforcer 和 Javadoc 全部通过。
- 引入 `ja-agent-observability` 监控 `ja.agent.run.active`、`ja.agent.run.waiting`、模型耗时、token 用量、审批等待时间与失败率。
- 在 `ja.agent.observability.allowed-*` 中维护低基数标签白名单。

## 上线核对表

| 检查项 | 验收标准 |
| --- | --- |
| 运行环境 | JDK 21+，编译开启 `-parameters`，无 preview flags |
| 会话隔离 | `SessionKey` 由服务端鉴权结果构造 |
| 密钥 | 通过 `CredentialResolver` 读取，日志/SSE/指标无明文 |
| 幂等 | 写请求带 `operationKey`，重试复用原 run |
| 审批 | 敏感工具已加 `requiresApproval` 或 `GuardrailDecision.Ask`，验证过过期与并发审批 |
| 流式 | 断线重连可按序号回放，断开不误取消后台 run |
| 存储 | 生产同版本数据库完成建表校验与重启恢复演练 |
| 优雅停机 | runtime、HTTP transport 与 DataSource 关闭顺序及超时一致 |

[JDBC 持久化](/integrations/jdbc-store) · [HITL 审批](/core/hitl-approval) · [Micrometer 可观测性](/integrations/observability)
