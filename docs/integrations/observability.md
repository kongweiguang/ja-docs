<!-- @author kongweiguang -->

# Micrometer 可观测性

`ja-agent-observability` 提供 `JaObservability.middleware(...)`，把 Agent 运行事件转换为 Micrometer metrics 与可选 Observation。它不要求核心模块依赖 Micrometer。

```java
AgentMiddleware metrics = JaObservability.middleware(meterRegistry);
AgentMiddleware traced = JaObservability.middleware(
        meterRegistry, observationRegistry, JaObservabilityOptions.defaults());
```

## 指标

核心 meter 名称以 `ja.agent.` 开头：

| 指标 | 类型 / 含义 |
| --- | --- |
| `ja.agent.run`, `ja.agent.run.duration` | run 终态计数与活跃执行耗时（审批等待不计入） |
| `ja.agent.run.active`, `ja.agent.run.waiting` | 执行中、等待审批的 gauge |
| `ja.agent.turn`, `ja.agent.turn.duration` | turn 结果计数与耗时 |
| `ja.agent.model.call`, `ja.agent.model.duration`, `ja.agent.model.tokens` | 模型调用、耗时及 input / output / cache / reasoning / total token 维度 |
| `ja.agent.tool.call`, `ja.agent.tool.duration` | 工具调用结果与耗时 |
| `ja.agent.approval.requested`, `ja.agent.approval.resolved`, `ja.agent.approval.wait.duration` | 审批请求、决定及等待时间 |
| `ja.agent.output.correction` | 结构化输出纠错次数 |
| `ja.agent.subrun` | 子任务终态计数 |

## 控制标签基数

Provider、model、tool name、outcome、api 和 strategy 等标签经过 allowlist 归一化；不把 session id、tenant id、原始错误文字或 prompt 内容写入标签。允许列表在 `JaObservabilityOptions` / Starter `ja.agent.observability.*` 中配置。默认指标启用；Observation tracing 默认关闭。计时直方图需显式开启。

重启恢复后可用 concrete `ObservabilityMiddleware.initializeWaitingRuns(count)` 从持久化快照恢复等待 gauge。监控 exporter 异常被限制在 middleware 内，不传播到 Agent 主流程。

::: info Observation 与指标
可以只装 `MeterRegistry` 做指标；传入 `ObservationRegistry` 后还可创建调用上下文追踪。是否导出 trace 由部署中的 Observation handler 配置决定。
:::

[生产检查](/reference/production-guide) · [Spring 属性表](/guide/spring-boot)
