<!-- @author kongweiguang -->

# 变更日志与 v1.0.0 升级指南

本页记录 Ja 从 `0.3.0` 到 **`1.0.0` 统一架构** 的全部里程碑变更，以及面向 `0.3.x` 用户的升级对照表。

---

## [1.0.0] — 统一架构与 Phase 10 完整能力版

`1.0.0` 是 Ja 的首个统一架构正式基线，完成了**持久化执行引擎、能力优先包结构、分组目录与全套官方扩展**的全面收敛（零历史兼容包袱）：

### 新增能力
- **统一持久化状态机与崩溃恢复**：单 `RunEngine` 驱动 6 阶段推进；全部工具批（含普通工具批与挂起批）在执行前原子提交 `RunCommit.PrepareToolBatch` 落盘 `ToolIntent` 与 `RunCheckpoint`；失去 `ExecutionFence` 时抛出 `IntentFenceLostException` 硬阻断副作用；新增 `RunRecoveryScanner` 自动崩溃接管与 `session.resolveUnknownOutcome(OutcomeResolutionRequest)` 人工账本核对闭环。
- **统一挂起模型（`SuspensionBatch`）**：合并工具审批（`APPROVAL`）、内置 `ask_user` 结构化表单提问（`USER_INPUT`）与 `wait_subtasks` 子任务等待（`CHILD_WAIT`）；`AgentTool.environmentFingerprint()` 纳入指纹防审批漂移。
- **Google Gemini 原生流式协议**：`ja-ai` 新增 `GoogleGeminiProvider`（`ModelRef.gemini(...)`），与 OpenAI Completions / OpenAI Responses / Anthropic Messages / Mock 组成五大原生协议适配。
- **多配置路由与治理**：新增 `RunProfile`、`TurnPlanner`、`FallbackModelRouter`、`RunBudget`、`LoopGuardPolicy`、`ExecutionAdmissionPolicy`、`PromptCachePolicy`、`AgentAsTool` 及 4 个内置子任务协作工具。
- **4 个新官方模块**：
  - `extensions/ja-agent-skills-jdbc`：单表 `ja_skill` 读写分离 `JdbcSkillSource` / `JdbcSkillSchema` / `JdbcSkillWriter`，配合 `ja-agent-skills` 新增的 `SkillScope` + `SkillsExtension.scoped(SkillCatalogResolver)` 实现多租户动态技能隔离；
  - `extensions/ja-agent-workspace`：纯 JDK 最小 3+1 `Workspace` SPI、`LocalWorkspaceProvider`（`SANDBOXED`/`ROOTED`）与 5 个标准文件/命令工具；
  - `extensions/ja-agent-sandbox-docker`：零重依赖 Docker CLI 沙箱后端（默认 `network=none`、资源限额与 `OUTCOME_UNKNOWN` 映射）；
  - `ja-agent-testkit`：`ScriptedModelScenario`、`RecordingTool`、`ApprovalScenario`、`ManualClock`、`FaultInjectingStore`、`AgentEventAssertions` 与 `StoreContract`。
- **10 表多租户 JDBC 存储**：`ja-agent-store-jdbc` 升级为 10 张 `ja_*` 关系表，新增 MySQL 8.4 `utf8mb4_0900_bin`（`NO PAD`）强制排序规则校验。
- **完整可观测性**：`ja-agent-observability` 提供 30 项低基数 Micrometer 指标、7 项 Observation（含 8 项 OTel `gen_ai.*` 属性）与 `OtelExecutionTraceBridge` W3C 传播。
- **模块目录分组与独立 `ja-bom`**：7 个扩展收拢至 `extensions/`，2 个 Starter 收拢至 `starters/`，提供独立 `ja-bom`。

### 破坏性变更（从 `0.3.x` 迁移到 `1.0.0` 对照表）

| 变更维度 | `0.3.x` 旧写法 | `1.0.0` 新写法 |
| --- | --- | --- |
| 扩展与 Starter 根包名 | `io.github.kongweiguang.ja.{store.jdbc,skills,mcp,observability,spring,solon}` | 统一对齐 `ja-agent-*` → **`io.github.kongweiguang.ja.agent.{store.jdbc,skills,mcp,observability,spring,solon}`** |
| 核心包结构 | 含 `.domain.` / `.application.` / `.infrastructure.` 三层包段 | **能力优先扁平包**（`run` / `session` / `store` / `tool` / `execution` / `suspension` / `context` / `middleware` / `governance` / `profile` / `subrun` / `output` / `extension` / `event` / `delivery` / `trace`） |
| Store 实现类命名 | `InMemorySessionStore` / `JsonlSessionStore` / `JdbcSessionStore` / `JdbcSessionSchema` | **`InMemoryAgentStore`** / **`JsonlAgentStore`** / **`JdbcAgentStore`** / **`JdbcAgentSchema`** |
| Builder 注入存储 | `Ja.agent().sessionStore(store)` | **`Ja.agent().store(store)`** |
| 发起带幂等键运行 | `session.prompt(text, operationKey)` | **`session.start(RunRequest.<String>builder().text(text).operationKey(opKey).build())`** |
| 结构化运行返回类型 | `StructuredAgentRun<T>` / `.structuredResult()` | 统一 **`AgentRun<T>`** / **`.result()`** → `CompletionStage<AgentResult<T>>` |
| HITL 审批挂起与恢复 | `agent.approval.*` / `pendingApprovals()` / `session.resume(...)` | **`agent.suspension.*`** / **`session.openSuspension(runId)`** / **`session.submitSuspension(runId, batchId, SuspensionSubmission)`** |
| SSE 桥接方法签名 | 4 参或 numeric cursor `bridge(run, 0, timeout)` | **`sseBridge.bridge(run, lastEventId, timeout)`**（三段游标 `journalCursor:streamEpoch:liveSequence`） |
| JDBC 表结构 | 6 张旧表（`ja_session_entry` 等） | **10 张统一新表**（`ja_session` / `ja_entry` / `ja_attachment` / `ja_operation` / `ja_run` / `ja_checkpoint` / `ja_tool_intent` / `ja_suspension` / `ja_suspension_item` / `ja_run_event`）；检测到旧表将显式拒绝启动 |

---

## [0.3.2] — 2026-12-22

- 新增三层渐进式上下文压缩：`ObservationPruner`（Tier-1）、Token 驱动原子边界切割与 Split-Turn `CompactionPlanner`（Tier-2）、`ContextOverflowClassifier` 超窗自愈恢复（Tier-3）以及 `UsageAnchor` 真实用量校准。
- 新增 `DeterministicSummaryGenerator` 与分块增量 `ModelSummaryGenerator`，并补充压缩 Micrometer 指标与 `ja.agent.compaction.*` 全量配置。
- 将 `outputReserveTokens` 与 `CompletionRequest.maxTokens` 解耦，修复 Anthropic `MEDIUM`/`HIGH` 思考预算冲突，并将历史附件预检收敛至 `effectiveHistory`。

## [0.3.1] — 2026-12-22

- 新增 `ja-agent-solon-starter`（Solon `4.1.1` SPI 自动装配、显式 `Props` 绑定、`@JaTool` 扫描、可选观测与 `solon-web-sse` 断线重连 SSE 桥）。
- 新增面向 AI 编程助手的官方 `SKILL.md`。

## [0.3.0] — 2026-12-22

- 首个发布至 Maven Central 的纯 Java 21 后端 Agent 运行时版本（7 个初始库模块），提供 Pi 双层循环、Tree Session + CAS、HITL 审批、结构化输出、原生多模态、子任务协作、Streamable HTTP MCP、懒加载 `SKILL.md`、Micrometer 可观测性、Spring Boot Starter 与 Checkstyle / SpotBugs / PostgreSQL 16 / MySQL 8.4 CI 门禁。
