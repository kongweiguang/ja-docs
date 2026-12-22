<!-- @author kongweiguang -->

# 上生产指南

Ja 提供执行与持久化边界；多租户授权、凭据来源、网络策略和数据保留仍由部署应用负责。按以下边界完成上线设计。

## 多租户和凭据

- 对每个请求在服务端确定 `SessionKey(tenantId, userId, sessionId)`，验证会话访问权后才查找 session 或 run。
- 把 operation key 置于经授权的租户 / 用户范围内。不要信任客户端直接提交的 tenant id 作为授权结果。
- 为 `CredentialResolver` 提供外部密钥管理后端；credential id 可用于选择密钥，secret 不写入 `ModelRef`、properties 日志或错误响应。
- 工具 guardrail 在调用前做租户与业务权限检查。MCP server 和 Skills 来源也要按外部配置输入管理。

## SSE 与运行生命周期

`AgentSseBridge` 支持 heartbeat、按 `afterSequence` 回放和重连；传输断开释放 subscriber，不会自动 abort 后台 AgentRun。服务端需验证 run 归属，并给每个 run 设置可恢复的访问策略。关闭应用时 `ja.agent.shutdown-timeout` 默认 5 秒；为长工具、模型请求和连接池关闭设置一致的 deadline。

## 数据库上线

- 在 PostgreSQL 16 或 MySQL 8.4 上验证完整 DDL、复合租户键、collation、附件大对象列和执行 lease。
- 使用 `JdbcSessionSchema.install` 后确认 verifier 成功；备份并演练审批等待中的进程重启恢复。
- 外部 JDBC 集成测试会重建七张 `ja_*` 表。只允许在 disposable database 上显式启用 destructive reset。
- 设定附件保留和删除周期，核对备份也覆盖数据库大对象。

## 质量门禁与运行观测

发布前至少运行项目 CI 使用的构建与质量门禁：Maven `verify`、Checkstyle、SpotBugs、依赖 Enforcer；外部数据库集成另在隔离环境运行。观察 active/waiting runs、model latency、token 用量、tool outcome、审批等待和 run 失败率。指标标签使用 allowlist，避免租户或任意用户输入造成高基数。

## 部署清单

| 项目 | 验收 |
| --- | --- |
| Java | JDK 21+，无 preview flags |
| 身份 | `SessionKey` 由服务端授权后生成 |
| Secret | 使用 resolver / Secret Manager，日志和 telemetry 无明文 |
| 幂等 | 写请求携带稳定 operation key，重复请求可恢复既有 run |
| 审批 | 超时、过期恢复、重复提交和并发认领已验证 |
| 流式 | 断线重连按序号 replay；HTTP disconnect 不误取消 run |
| 存储 | 实际生产数据库主版本完成 schema 和恢复验证 |
| 关闭 | runtime、HTTP transport、DataSource 与应用 deadline 协调 |

[Jdbc store](/integrations/jdbc-store) · [HITL 审批](/core/hitl-approval)
