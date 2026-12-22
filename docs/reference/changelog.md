<!-- @author kongweiguang -->

# 变更日志

## v0.3.1 — Solon Starter 与 AI Skill

Ja 0.3.1 新增 Solon Starter 模块（发布模块总数增至 8 个），提供官方 AI Coding Agent Skill，并全面重写中文入门与核心文档。

### 新增与改进

- 新增 `ja-agent-solon-starter`：支持 Solon `4.1.1` SPI 插件自动装配、显式 `ja.agent.*` `Props` 绑定、`@JaTool` 扫描（含单例代理回退）、可选 Micrometer 观测以及可选 `solon-web-sse` 可重连 SSE 桥。
- 新增 `ja-agent` AI Skill（`SKILL.md`）与[AI Skill 使用指南](/guide/ai-skill)，帮助 AI 编程助手准确调用 Ja API。
- 重写快速开始、框架集成与核心机制文档，补充可直接复制运行的示例代码与更清晰的分步说明。
- 修正 README 与文档中的 API 示例（如 `batch.approvals()`、`NATIVE_JSON_SCHEMA`）。

## v0.3.0 — 正式版

Ja 0.3.0 发布七个初始 Java 21 模块，覆盖纯 Java Agent 核心、模型协议、工具、存储和可选生产集成。

### Runtime 与会话

- 引入 Pi 风格的内外双层循环、独立 steering / follow-up 队列和虚拟线程工具批。
- 提供追加式 Tree Session、branch、context compaction、operation key 幂等和 CAS 冲突处理。
- 增加跨租户 JDBC session / approval store、运行执行 lease 和二进制附件持久化。

### 安全与输出

- 提供 `ToolGuardrail`、middleware、工具输出裁剪及两阶段工具调用预检。
- 支持冻结工具批的 HITL 审批、过期处理、并发认领与原运行恢复。
- 增加基于 JSON Schema 的 `OutputContract<T>`、AUTO strategy 和有界自纠错。
- 增加图片 / 文档附件预算、MIME 与 magic bytes 校验及 sub-run 深度和并发限制。

### Provider 与扩展

- 内置 OpenAI Completions、OpenAI Responses、Anthropic Messages 和 Mock provider。
- 增加 Streamable HTTP MCP、懒加载 `SKILL.md`、Micrometer / Observation、Spring Boot Starter 与可重连 SSE。
- 提供 PostgreSQL 16、MySQL 8.4 和 H2 JDBC schema 适配及 schema verification。

完整模块坐标见[模块与依赖基线](./modules-and-deps)，运行和迁移约束见[上生产指南](./production-guide)。
