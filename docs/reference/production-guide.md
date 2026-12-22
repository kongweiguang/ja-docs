<!-- @author kongweiguang -->

# 上生产架构与检查清单

将 Ja 1.0 从本地 Demo 推向高并发、多租户、多副本的生产服务，核心是把**身份隔离、持久化事务、SSE 网关、崩溃恢复、沙箱边界与指标告警**六件事做到位。

## 1. 推荐生产部署拓扑

```text
浏览器 / 移动端 / 业务调用方
        │  HTTP POST (带 operationKey) / SSE (带 Last-Event-ID: journal:epoch:seq)
        ▼
反向代理 / API Gateway (Nginx / ALB：关闭 SSE 缓冲、长连接超时 >= 10m、透传 Last-Event-ID)
        │
        ▼
无状态 Java 21 服务集群 (Pod 1 .. Pod N)
  ├─ 每进程 1 个共享 AgentRuntime (autoRecovery=true, instanceId=HOSTNAME)
  ├─ 暴露 /metrics (Prometheus 抓取 30 项低基数 Micrometer 指标)
  ├─ 可选挂载 McpExtension / SkillsExtension.scoped(...) / DockerWorkspaceProvider
  └─ 共享 JdbcAgentStore (PostgreSQL 16 或 MySQL 8.4 utf8mb4_0900_bin)
```

## 2. 上线前 6 维核对清单

### 一、运行时与生命周期
- [ ] **全局单例 `AgentRuntime`**：应用启动时创建 1 个实例，停机时确保执行 `runtime.close()`，设置合理的 `shutdownTimeout`（如 `15s`）以配合 Kubernetes `terminationGracePeriodSeconds`。
- [ ] **显式 `instanceId`**：在多副本环境下用 Pod 名或主机名设置 `.instanceId(...)`，便于排查 `ja_run.owner_id` 租约归属。
- [ ] **编译参数 `-parameters`**：确认构建流水线中的 `maven-compiler-plugin` / Gradle 已配置 `-parameters`，避免 `@JaTool` 参数名退化为 `arg0`。
- [ ] **开启准入限流与预算治理**：为不同业务角色配置 `RunBudget`、`LoopGuardPolicy` 与 `ExecutionAdmissionPolicy`（控制全局/单租户最大并发运行与并行工具数）。

### 二、安全与多租户隔离
- [ ] **服务端构造 `SessionKey`**：先由网关/认证中间件核验当前登录用户的 `tenantId` 与 `userId`，严禁直接信任前端传入的租户 ID。
- [ ] **零明文密钥**：`ModelRef` 只填 `credentialId`，密钥来自环境变量或 KMS/Vault `CredentialResolver`；确认不在 `application.yml` 仓库文件中提交明文 `api-key`。
- [ ] **高危工具强制审批**：写资金、删数据、调外部写接口的工具标记 `requiresApproval = true` + `ReplayPolicy.NEVER`，并配合 `ToolGuardrail` 校验金额与租户越权。
- [ ] **多租户 Skills 防泄漏**：多租户场景必须使用 `SkillsExtension.scoped(SkillCatalogResolver)` 而非共享单租户 `SkillsExtension`。
- [ ] **命令执行环境边界**：生产不可信脚本必须使用 `ja-agent-sandbox-docker`（保持 `networkMode="none"`、配置 `cpus` / `memory` / `readOnlyRootfs(true)` / 非 root `containerUser`），严禁在公网多租户服务中开启 `LocalWorkspaceProvider` 的 `allowCommands=true`。

### 三、存储与崩溃恢复
- [ ] **切换 `JdbcAgentStore`**：多节点部署禁止使用 `InMemoryAgentStore` 或 `JsonlAgentStore`；MySQL 8.4 确认全部标识列为 `utf8mb4_0900_bin`（`NO PAD`）且启动通过 `JdbcAgentSchema.verify(dataSource)`。
- [ ] **写接口传递 `operationKey`**：前端发送消息与提交审批/核对按钮都生成并复用稳定的 `operationKey`，确保弱网重试幂等。
- [ ] **开启 `autoRecovery(true)`**：配置 `executingClaimLease`（如 `60s`）与 `recoveryInterval`（如 `30s`），确保 Pod 异常重启后可自动接管活跃运行并处理过期审批。
- [ ] **建立 `OUTCOME_UNKNOWN` 运维处理 SOP**：为 `ja.agent.tool.outcome.unknown` 配置高优先级告警，并在内部运营后台接入 `session.resolveUnknownOutcome(...)` 处理页面。

### 四、SSE 网关与反向代理配置

如果服务前端经过 Nginx / APISIX / ALB，请务必检查以下代理配置，否则流式输出会被网关缓存成“憋几十秒一次性吐出”或频繁断连：

```nginx
location /api/ {
    proxy_pass http://ja-backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;          # 必须关闭缓冲，否则 SSE 增量无法实时下发
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_read_timeout 600s;      # 不低于 ja.agent.sse.max-timeout
    proxy_send_timeout 600s;
}
```

前端重连注意事项：
- 记住最后收到的 SSE `id`（格式 `journalCursor:streamEpoch:liveSequence`），重连时通过 `Last-Event-ID` 头传回；
- 监听 `event: stream.gap` 帧——一旦收到（如服务端重启导致 `streamEpoch` 变化或慢客户端缓冲溢出），立即拉取一次会话/运行快照接口补全 UI；
- 用户关闭页面时无需调用 `abort`，仅当用户明确点击“停止生成”按钮时才调用业务取消接口触发 `run.abort(...)`。

### 五、可观测性与核心告警指标

建议在 Prometheus / Grafana 中至少配置以下 6 条核心看板与告警：

| 指标 | 建议监控 / 告警策略 |
| --- | --- |
| `ja.agent.tool.outcome.unknown` | **P1 告警（> 0 即通知）**：说明存在待人工核对的外部写副作用 |
| `ja.agent.run{outcome="error"}` / 总数 | 监控运行错误率突增 |
| `ja.agent.model.duration`（P95 / P99） | 监控上游大模型首字与整包响应延迟（需开启 `histogramEnabled=true`） |
| `ja.agent.run.active` & `ja.agent.run.waiting` | 观察集群实时并发水位与积压待审批数量 |
| `ja.agent.loop_guard.triggered{action="terminate"}` | 排查模型提示词或坏工具引发的死循环 |
| `ja.agent.compactions.total{trigger="overflow"}` | 监控 Tier-3 超窗应急压缩频率，若偏高应适当下调 `autoCompactThreshold` 或增大 `safetyMarginTokens` |
