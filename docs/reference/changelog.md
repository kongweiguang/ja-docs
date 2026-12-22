<!-- @author kongweiguang -->

# 变更日志

## v0.3.0 — 正式版

Ja 0.3.0 发布八个 Java 21 模块，覆盖纯 Java Agent 核心、模型协议、工具、存储和可选生产集成。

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
- 增加 Streamable HTTP MCP、懒加载 `SKILL.md`、Micrometer / Observation、Spring Boot Starter、Solon Starter（`ja-agent-solon-starter`）与可重连 SSE。
- 提供 PostgreSQL 16、MySQL 8.4 和 H2 JDBC schema 适配及 schema verification。

完整模块坐标见[模块与依赖基线](./modules-and-deps)，运行和迁移约束见[上生产指南](./production-guide)。
