---
title: 上生产架构与检查清单
description: Ja 0.3.3 多副本生产部署拓扑、两阶段 drain() 优雅停机、Nginx SSE 配置、6 维上线清单与核心告警策略。
---

<!-- @author kongweiguang -->

将 Ja 0.3.3 推向高并发、多租户、多副本生产环境，核心是把**身份隔离、事务持久化、SSE 网关、崩溃恢复、沙箱边界与指标告警**六件事做到位。

## 1. 推荐生产部署拓扑

```mermaid
flowchart TB
    Client["浏览器 / 移动端 / 业务服务<br/>POST /runs (operationKey) · GET /runs/{id}/events (Last-Event-ID)"]
    GW["API Gateway / Nginx / ALB<br/>proxy_buffering off · 超时 >= 10m · 透传 Last-Event-ID"]
    subgraph K8s["无状态 Java 21 服务集群 (Pod 1 .. Pod N)"]
        P1["Pod 1: 单例 AgentRuntime + Actuator JaAgentHealthIndicator"]
        P2["Pod 2: 单例 AgentRuntime + autoRecovery=true"]
    end
    DB[("共享 JdbcAgentStore<br/>PostgreSQL 16 / MySQL 8.4 (utf8mb4_0900_bin)")]
    Prom["Prometheus / Grafana<br/>抓取 37 项低基数 Micrometer 指标"]

    Client --> GW --> P1 & P2
    P1 & P2 --> DB
    P1 & P2 -. /metrics .-> Prom
```

## 2. 上线前 6 维核对清单

### 一、运行时与优雅停机
- [ ] **全局单例 `AgentRuntime`**：设置显式 `instanceId`（如 Pod 名）与合理 `shutdownTimeout`（`15s`）。
- [ ] **两阶段优雅排空**：收到 `SIGTERM` 时先执行 `runtime.drain(Duration)`（状态切 `DRAINING`，配合 Actuator `JaAgentHealthIndicator` 摘除 K8s 流量），再关闭实例。
- [ ] **编译参数 `-parameters`**：确认 CI 流水线已开启。

### 二、安全与多租户隔离
- [ ] **服务端构造 `SessionKey`**：严禁信任前端传入的 `tenantId` / `userId`。
- [ ] **零明文密钥**：`ModelRef` 只填 `credentialId`，生产不提交明文 API Key。
- [ ] **高危工具强制审批 + `ReplayPolicy.NEVER`**。
- [ ] **多租户 Skills 使用 `SkillsExtension.scoped(...)`**。
- [ ] **不可信脚本使用 `ja-agent-sandbox-docker`**（保持 `DockerSecurityPolicy` 默认禁网与 `--cap-drop=ALL`）。

### 三、存储、幂等与崩溃恢复
- [ ] **启用 `ja.agent.store.type: jdbc` 且 `auto-install-schema: false`**（由 Flyway/Liquibase 执行 `JdbcAgentSchema.ddlScript(JdbcDialect)`）。
- [ ] **拆分 `POST /runs` 与 `GET /runs/{runId}/events`**；客户端复用 `operationKey`，遇到 **`C0409`** 查原 key 对账绝不换 key。
- [ ] **区分 `CANCEL_REQUESTED` 与 `CANCELLED`**（检查 `CancelResult`）。
- [ ] **确认 `autoRecovery` 开启**（JDBC 模式下省略配置默认即 `true`）并建立 `OUTCOME_UNKNOWN` 核对 SOP。

### 四、Nginx / 网关 SSE 配置

```nginx
location /runs/ {
    proxy_pass http://ja-backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;          # 必须关闭缓冲
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_read_timeout 600s;      # >= ja.agent.sse.max-timeout
    proxy_send_timeout 600s;
}
```

### 五、核心告警指标（37 项中必盯 8 项）

| 指标 | 告警策略 |
| --- | --- |
| `ja.agent.tool.outcome.unknown` | **P1（> 0 即告警）**：待人工核对的外部写副作用 |
| `ja.agent.lease.renew.failures` | **P1/P2**：租约续期失败，警惕 DB 抖动或脑裂 |
| `ja.agent.recovery.backlog` | 恢复积压持续增长时排查节点异常或 DB 延迟 |
| `ja.agent.admission.wait` | 并发准入等待飙升时考虑扩容或调优配额 |
| `ja.agent.run{outcome="error"}` | 运行错误率突增 |
| `ja.agent.model.duration`（P95/P99） | 上游大模型延迟劣化 |
| `ja.agent.loop_guard.triggered{action="terminate"}` | 死循环保护触发 |
| `ja.agent.compactions.total{trigger="overflow"}` | Tier-3 超窗压缩频率偏高 |
