---
title: 错误码与排障手册
description: 全部 28 个 JaErrorCode（A0100..C0409）稳定五位错误码、推荐 HTTP 状态、可重试性与精确恢复动作速查表。
---

<!-- @author kongweiguang -->

Ja 在 `io.github.kongweiguang.ja.ai.error.JaErrorCode` 中定义了 **28 个稳定五位错误码**，按故障来源分为三段：
- **`A****`（Client / Caller）**：调用方参数、权限、预算、附件或并发版本冲突；
- **`B****`（System / Runtime）**：运行时内部状态、取消、慢订阅、死循环或副作用未知；
- **`C****`（Upstream / External）**：上游大模型、网络超时、协议错误、结构化输出或入库受理结果未知。

## 1. 高频关键错误恢复原则（必读）

:::danger[两个绝不能搞错的恢复动作]
1. **`C0409`（`RUN_ADMISSION_OUTCOME_UNKNOWN`）**：`session.start(...)` 在受理边界遭遇超时/断连，运行可能已落库。**绝不要换用新的 `operationKey` 重试**，必须用**原 `operationKey`** 查询对账！
2. **`B0400`（`RUN_OUTCOME_UNKNOWN`）**：写操作工具（`ReplayPolicy.NEVER`）在派发后失去确认（崩溃、超时或 Docker/MCP 断连）。**绝不要静默重放**，必须先查证下游真实状态，再调用 `session.resolveUnknownOutcome(...)`！
:::

## 2. `A****` — 客户端与调用方错误（13 项）

| 错误码 | 枚举名 | 推荐 HTTP | 可重试 | 含义与恢复动作 |
| --- | --- | --- | --- | --- |
| `A0100` | `INVALID_ARGUMENT` | 400 | 否 | 请求参数非法或缺失必填字段；修正参数后再提交 |
| `A0101` | `DIAGNOSTIC_INVALID` | 400 | 否 | 诊断或结构化输入格式非法 |
| `A0400` | `CLIENT_ERROR` | 400 | 否 | 上游模型返回 4xx 客户端错误（非 401/413/429）；检查请求体与模型参数 |
| `A0401` | `UNAUTHORIZED` | 401 | 否 | 凭据缺失或鉴权失败（401/403 响应体已被传输层丢弃）；检查 `credentialId` 与环境变量/KMS |
| `A0403` | `EXECUTION_REJECTED` | 403 | 否 | 策略拒绝、并发准入拒收或 `DRAINING` 状态不再受理新运行 |
| `A0409` | `SUSPENSION_CONFLICT` | 409 | 需刷新 | 挂起批 `revision` 或会话树 CAS 版本冲突（`SessionConflictException`）；重新读取最新状态后再提交 |
| `A0410` | `SUSPENSION_EXPIRED` | 410 | 否 | 挂起审批/表单项已超过 `expiresAt` 过期 |
| `A0413` | `REQUEST_TOO_LARGE` | 413 | 触发压缩 | 请求体过大（HTTP 413）；可触发 Tier-3 应急压缩或减小附件体积 |
| `A0415` | `UNSUPPORTED_MEDIA` | 415 | 否 | 附件 MIME 类型不被允许或当前模型不支持该模态 |
| `A0429` | `RATE_LIMITED` | 429 | **是** | 触发上游限流；`RetryPolicy` 会按 `Retry-After` 指数退避重试 |
| `A0701` | `INVALID_ATTACHMENT` | 400 | 否 | Base64 无效、魔数校验失败或 SHA-256 不匹配 |
| `A0702` | `ATTACHMENT_TOO_LARGE` | 413 | 否 | 超过单文件/单请求字节或数量预算（默认 10 MiB / 25 MiB） |
| `A0703` | `CONTEXT_BUDGET_EXCEEDED` | 400 | 否 | 压缩后仍超出 `ContextBudget` 可用窗口 |
| `A0704` | `BUDGET_EXCEEDED` | 429 / 402 | 否 | 超出 `RunBudget`（调用数/Token/时长/费用）或 `REQUIRE_PRICING` 下缺少定价 |

## 3. `B****` — 系统与运行时错误（6 项）

| 错误码 | 枚举名 | 推荐 HTTP | 可重试 | 含义与恢复动作 |
| --- | --- | --- | --- | --- |
| `B0001` | `INTERNAL_ERROR` | 500 | 视情况 | 运行时内部异常；检查脱敏日志与 Trace |
| `B0100` | `CANCELLED` | 499 / 200 | 否 | 被协作取消令牌或业务中止指令取消 |
| `B0200` | `SLOW_SUBSCRIBER` | — | 重连 | 订阅者有界队列溢出被隔离（`stream.gap`）；客户端重新拉取快照并重连 SSE |
| `B0300` | `PROVIDER_NOT_FOUND` | 503 | 可故障转移 | 未找到对应 `ModelApi` / `Provider` 适配器 |
| `B0400` | `RUN_OUTCOME_UNKNOWN` | 409 | **禁盲重试** | 存在 `OUTCOME_UNKNOWN` 工具意图；查证下游后调用 `session.resolveUnknownOutcome(...)` |
| `B0401` | `LOOP_DETECTED` | 422 | 否 | `LoopGuardPolicy` 检测到重复调用或连续失败死循环并终止运行 |

## 4. `C****` — 上游模型与外部边界错误（8 项）

| 错误码 | 枚举名 | 推荐 HTTP | 可重试 | 含义与恢复动作 |
| --- | --- | --- | --- | --- |
| `C0001` | `PROVIDER_ERROR` | 502 | 5xx 可重试 | 上游模型返回 5xx 或服务异常 |
| `C0100` | `NETWORK_TIMEOUT` | 504 | **是** | HTTP/SSE 连接、读或写超时 |
| `C0101` | `TOOL_TIMEOUT` | 504 | 仅 `SAFE` | 工具执行超时；若为 `NEVER` 或容器/MCP 写操作则会转入 `OUTCOME_UNKNOWN` |
| `C0200` | `PROTOCOL_ERROR` | 502 | 谨慎 | 流式协议解析失败或 **Google Gemini 提前 EOF 缺少终态 `finishReason`** |
| `C0210` | `OUTPUT_VALIDATION_FAILED` | 422 | 否 | 结构化输出在耗尽自纠错次数后仍未通过 Draft 2020-12 校验 |
| `C0211` | `UNSUPPORTED_RESPONSE_FORMAT` | 400 | 自动回退 | 上游不支持原生 JSON Schema；`AUTO` 模式自动降级为 `TOOL_FALLBACK` |
| `C0212` | `CONTEXT_LENGTH_EXCEEDED` | 413 | Tier-3 压缩 | 上游模型报告上下文长度超窗；自动触发 Tier-3 应急压缩并重试（默认 1 次） |
| `C0409` | `RUN_ADMISSION_OUTCOME_UNKNOWN` | 409 | **查原 key** | `start(...)` 入库受理结果未知；**绝不要更换 `operationKey`**，按原 key 查询对账 |
