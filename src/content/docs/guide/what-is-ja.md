---
title: 架构总览与设计理念
description: 理解 Ja 0.3.4 的极简微内核哲学、核心对象生命周期、14 工程模块版图与 8 条运行时不变量。
---

<!-- @author kongweiguang -->

**Ja（驾）** 是一个用**纯 Java 21** 编写、采用 Apache-2.0 协议开源的后端 AI Agent 运行时框架。它把大模型推理、工具调用、会话持久化、人工审批、结构化输出、多模态附件、子任务委派以及工作区/沙箱执行，组织成一套**边界清晰、状态显式、可审计、可恢复**的服务端执行核心。

与追求“大而全平台”的框架不同，Ja 遵循 **Pi 的极简运行时哲学**：核心层只保留 Agent 运行必不可少的机制，零 Spring、零 Solon、零 JDBC、零 Micrometer 绑定，也零 Rust/Node.js 构建依赖；所有存储、协议、技能、工作区、沙箱与可观测性都作为独立可选扩展挂载在边缘。

## 为什么选择 Ja？

| 方案 | 优势 | 典型局限 |
| --- | --- | --- |
| 直接调用厂商 LLM SDK | 上手快、控制直接 | 缺少多轮会话树、工具批并发、审批挂起恢复、崩溃恢复、预算/死循环保护与统一流式背压 |
| Python / Node Agent 框架 | 社区示例多 | 需在 Java 业务系统旁维护跨语言服务、额外的部署/监控链路与鉴权同步成本 |
| 重型一体化 AI 平台 | 内置 UI / 网关 / 向量库 | 将 Web 框架、数据库与厂商 SDK 深度耦合，难以嵌入现有多租户微服务体系 |
| **Ja 0.3.4** | **纯 Java 21 嵌入式运行时、零厂商 SDK 绑定、事务化持久化、统一 HITL 挂起、崩溃恢复、多租户原生隔离** | 专注后端核心运行时与标准扩展，不内置聊天 UI 或特定厂商生态绑定 |

## 适用场景

- **企业级业务助手与工单系统**：查询订单、调用内部 RPC/微服务、在退款或高危变更前暂停等待人工审批，审批通过后无缝续跑同一 `AgentRun`。
- **强类型数据提取与工作流节点**：借助 `OutputContract<T>` 直接把推理结果严格校验并解码为 Java Record，嵌入现有审批流、风控流或定时任务。
- **长程研究与多步骤任务编排**：支持中途插话（`SteeringQueue`）、追加待办（`FollowUpQueue`）、三层渐进式上下文压缩、子任务委派（`Sub-run`）与断线可重连 SSE 推送。
- **代码/文档分析与隔离执行**：通过 `ja-agent-workspace` 在受限目录读写文件，或通过 `ja-agent-sandbox-docker` 在默认禁网、最小权限的 Docker 容器中执行脚本和命令。

## 核心心智模型

理解 Ja 只需要记住 4 个核心对象及其生命周期边界：

```mermaid
flowchart LR
    RT["AgentRuntime<br/>(应用级单例 · 冻结配置 · 执行器)"]
    SS["AgentSession<br/>(按 SessionKey 隔离 · 单会话串行)"]
    RUN["AgentRun&lt;T&gt;<br/>(单次运行 · state / events / result / abort)"]
    ES["EventStream<br/>(独立有界缓冲 · 里程碑重放)"]
    RT --> SS --> RUN --> ES
```

### 生命周期黄金原则

1. **应用级共享 `AgentRuntime`**：启动时通过 `Ja.agent()...build()` 构建一个共享实例，停机时先调用 `runtime.drain(timeout)` 执行两阶段排空，再调用 `runtime.close()`（或由 Spring Boot / Solon 容器自动销毁）。**绝不要在每个 HTTP 请求里新建 `AgentRuntime`。**
2. **按需打开 `AgentSession`**：每次请求在服务端校验用户身份与归属权后，构造 `new SessionKey(tenantId, userId, sessionId)` 并调用 `runtime.openSession(key)`。同一 `SessionKey` 的并发运行会被会话执行门严格串行化，不同会话完全并行。
3. **运行与连接解耦**：`AgentRun<T>` 运行在 JDK 21 虚拟线程上。前端 SSE 断线、页面刷新或超时只会关闭订阅句柄，**绝不会中止后台执行中的 `AgentRun`**；前端携带 `Last-Event-ID` 重连即可无缝续传。

## 模块分层与仓库版图

Ja 0.3.4 的根 Maven Reactor 包含 **14 个工程**（`ja-parent` + `ja-bom` + **12 个库模块**），按核心、扩展（`extensions/`）与启动器（`starters/`）清晰分层：

```mermaid
flowchart TB
    subgraph Reactor["Ja 0.3.4 Maven Reactor (14 工程 / 12 库模块)"]
        direction TB
        Starters["starters/<br/>ja-agent-spring-boot-starter · ja-agent-solon-starter"]
        CoreMod["核心<br/>ja-agent-core · ja-ai"]
        ExtMod["extensions/<br/>store-jdbc · mcp · skills · skills-jdbc · workspace · sandbox-docker · observability"]
        Meta["辅助<br/>ja-bom · ja-agent-testkit"]
    end
    Starters --> CoreMod
    ExtMod --> CoreMod
    Meta -.版本/测试.-> CoreMod
```

### 能力优先的包结构（1:1 对齐 ArtifactId）

Ja 0.3.4 保留了 DDD 的依赖倒置、聚合约束和端口隔离，同时去掉了公共 API 中机械的 `domain / application / infrastructure` 三层包壳，每个模块的根包名与 ArtifactId 严格一一对应：

| 模块 | 根包名 | 核心职责 |
| --- | --- | --- |
| `ja-ai` | `io.github.kongweiguang.ja.ai` | `model` / `json` / `stream` / `error` / `spi` / `http` / `provider` / `media` |
| `ja-agent-core` | `io.github.kongweiguang.ja.agent` | `Ja`、`AgentRuntime`、`AgentSession` 及 `run`（含 `QueueDrainMode`） / `session` / `store` / `tool` / `execution` / `suspension` / `context` / `middleware` / `governance` / `profile` / `subrun` / `output` / `extension` / `event` / `delivery` / `trace` |
| `ja-agent-store-jdbc` | `io.github.kongweiguang.ja.agent.store.jdbc` | `JdbcAgentStore`、`JdbcAgentSchema`（`ja_schema_version` + 10 表，`ddlScript(JdbcDialect)`） |
| `ja-agent-mcp` | `io.github.kongweiguang.ja.agent.mcp` | `McpExtension`、`McpClient`、`McpServerConfig`、`McpEndpointPolicy`、`DispatchState`、`transport/*` |
| `ja-agent-skills` | `io.github.kongweiguang.ja.agent.skills` | `SkillsExtension`、`SkillScope`、`SkillCatalog`、`source/*`、`markdown/*` |
| `ja-agent-skills-jdbc` | `io.github.kongweiguang.ja.agent.skills.jdbc` | `JdbcSkillSchema`（`ja_schema_version` + `ja_skill`，`ddlScript(Dialect)`）、`JdbcSkillSource`、`JdbcSkillWriter` |
| `ja-agent-workspace` | `io.github.kongweiguang.ja.agent.workspace` | `WorkspaceProvider`、`Workspace`、`WorkspaceExtension`、`local/*`、`file/*`、`command/*`、`tool/*` |
| `ja-agent-sandbox-docker` | `io.github.kongweiguang.ja.agent.sandbox.docker` | `DockerWorkspaceProvider`、`DockerSandboxOptions`、`DockerSecurityPolicy`、`DockerCommandExecutor` |
| `ja-agent-observability` | `io.github.kongweiguang.ja.agent.observability` | `JaObservability`、`ObservabilityMiddleware`（37 项指标 + 7 项 Observation）、`OtelExecutionTraceBridge` |
| `ja-agent-spring-boot-starter` | `io.github.kongweiguang.ja.agent.spring` | `autoconfigure/*`（含 `ModelRouteResolver`、`JaAgentHealthIndicator`）、`properties/*`、`web/AgentSseBridge` |
| `ja-agent-solon-starter` | `io.github.kongweiguang.ja.agent.solon` | `JaAgentSolonPlugin`、`autoconfigure/*`（含 `ModelRouteResolver`）、`properties/*`、`web/AgentSseBridge` |
| `ja-agent-testkit` | `io.github.kongweiguang.ja.agent.testkit` | `ScriptedModelScenario`、`RecordingTool`、`ApprovalScenario`、`ManualClock`、`FaultInjectingStore`、`StoreContract` |

## 8 条不可破坏的运行时不变量

无论你使用纯 Java、Spring Boot 还是 Solon，也无论底层使用 Memory、JSONL 还是 JDBC，Ja 在核心运行时中强制保障以下 8 条不变量：

1. **单 Session 串行、跨 Session 并行**：核心无 `ThreadLocal` 隐式状态，`RunContext`、`ToolCallContext`、`CancellationToken` 在 JDK 21 虚拟线程之间显式传递。
2. **Pi 双层循环与双队列分离**：内层循环处理工具批与即时插话（`SteeringQueue`），外层在自然结束时排空追加指令（`FollowUpQueue`），双队列各自支持 `ONE_AT_A_TIME` / `ALL` 消费策略，并受 `PendingQueuePolicy`（默认 `64` 条 / `2 MiB`）有界保护。
3. **统一持久化工具批与原序落盘**：普通工具批与挂起审批批统一在执行前提交 `RunCommit.PrepareToolBatch`，原子落盘冻结的 `ToolIntent`；执行前若失去租约 Fence，抛出 `IntentFenceLostException` 硬阻断副作用；全批并发安全时并行执行，结果严格按模型原始顺序落盘。
4. **截断禁执行**：当模型返回 `StopReason.LENGTH`（输出被截断）或 Gemini 提前 EOF 缺少终态 `finishReason`（`C0200`）时，绝不执行残缺的工具调用。
5. **中止协议闭合**：取消运行后自动关闭所有打开的挂起批，为所有未执行调用补齐中止态 `ToolResultMessage`，确保会话历史中绝不残留悬空的 `toolCall`；对已派发但无法确认副作用的远程/容器调用标记为 `OUTCOME_UNKNOWN`。
6. **大输出头尾裁剪保护**：默认 `DefaultToolOutputProjector` 将单工具结果限制在 **64 KiB / 2,000 行**，超限时执行 UTF-8 安全的 `head + tail` 裁剪（尊重 `prunable = false` 工具）。
7. **Tree Session + CAS 乐观锁**：会话节点只追加；`branch(entryId)` 仅移动 `tip` 指针不复制历史；版本冲突或过期 Fence 以 `SessionConflictException`（`A0409`）显式拒绝。
8. **有界背压、断线保活与全链路脱敏**：每个事件订阅者独享独立有界队列（慢消费者隔离退出不阻塞生产者）；终态信号与 256 条历史缓冲解耦；SSE 断线绝不取消后台 `AgentRun`；所有对外事件载荷与异常诊断自动对密钥字段递归脱敏。

## 技术栈强约束

- **Java 21**：所有模块以 `--release 21` 与 `-parameters` 编译，**不需要** `--enable-preview`。
- **零厂商 SDK 污染**：Maven Enforcer 显式禁止传递引入 `com.openai:*`、`com.anthropic:*` 与 Jackson 3（`tools.jackson.core:*`）。
- **核心依赖基线**：HTTP/SSE 基于 **OkHttp 4.12.0**（挂在 `HttpTransport` SPI 后），JSON 基于 **Jackson 2.19.4**（挂在 `JsonCodec` SPI 后），Schema 校验基于 **NetworkNT 1.5.9**（Draft 2020-12），日志仅依赖 **SLF4J 2.0.17**。

## 下一步

- 动手跑起第一个 Agent：[快速开始](/guide/quickstart)
- 深入 6 阶段执行引擎与事件机制：[运行时、双层循环与事件体系](/core/runtime-and-loop)
- 查看 3 套可直接落地的端到端实战配方：[端到端实战 Cookbook](/guide/cookbook)
- 了解 7 大官方扩展模块：[扩展体系总览](/integrations/overview)
