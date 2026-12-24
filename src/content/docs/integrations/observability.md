---
title: 可观测性与追踪（ja-agent-observability）
description: 37 项低基数 Micrometer 指标（含 7 项实时运维指标）、7 项 gen_ai.* Observation 与跨虚拟线程/MCP 的 OtelExecutionTraceBridge。
---

<!-- @author kongweiguang -->

`ja-agent-observability` 将 Ja 运行时的全部 27 种 `AgentEvent` 及核心运维信号自动转换为 **37 项低基数 Micrometer 指标**（30 项事件指标 + 7 项实时运维指标）、**7 项 Micrometer `Observation`（含 OpenTelemetry `gen_ai.*` 语义约定）**，并提供可选的 **W3C Trace Context 虚拟线程传播桥接（`OtelExecutionTraceBridge`）**。

## 1. 引入依赖与完整接线

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-observability</artifactId>
  <version>0.3.4</version>
</dependency>
```

:::tip[务必同时接线 `middleware` 与 `operationalMetrics`]
在纯 Java 模式下，只配 `.middleware(obs)` 不会采集租约、恢复、准入、SSE、MCP、沙箱这 7 项实时运维指标！请使用 `JaObservability.create(...)` 并同时调用 **`.middleware(observability)`** 和 **`.operationalMetrics(observability.metrics())`**（Spring Boot / Solon Starter 会自动完成双接线及 `OtelExecutionTraceBridge` 装配）。
:::

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.observability.JaObservability;
import io.github.kongweiguang.ja.agent.observability.JaObservabilityOptions;
import io.github.kongweiguang.ja.agent.observability.ObservabilityMiddleware;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.observation.ObservationRegistry;

ObservabilityMiddleware observability = JaObservability.create(
        meterRegistry, ObservationRegistry.NOOP, JaObservabilityOptions.defaults());

AgentRuntime runtime = Ja.agent()
        .model(model)
        .middleware(observability)
        .operationalMetrics(observability.metrics())
        .traceBridge(JaObservability.otelTraceBridge())
        .build();
```

## 2. 7 项实时运维指标（Ja 0.3.4 新增）

| 指标名 | 类型 | 说明 |
| --- | --- | --- |
| `ja.agent.lease.renew.failures` | Counter | 租约续期失败次数（告警排查 DB 抖动或脑裂风险） |
| `ja.agent.recovery.scan.duration` | Timer | `RunRecoveryScanner` 单次扫描耗时 |
| `ja.agent.recovery.backlog` | Gauge | 待恢复运行积压数量 |
| `ja.agent.admission.wait` | Timer | 并发准入控制器等待耗时 |
| `ja.agent.sse.subscriptions.active` | Gauge | 当前活跃 SSE 订阅数 |
| `ja.agent.mcp.sessions.active` | Gauge | 当前活跃 MCP 远端会话数 |
| `ja.agent.sandbox.containers.active` | Gauge | 当前活跃 Docker 沙箱容器数 |

## 3. 30 项核心事件指标（全部低基数 Tag）

| 分组 | 指标名 |
| --- | --- |
| 运行与轮次（6） | `ja.agent.run`、`ja.agent.run.duration`、`ja.agent.run.active`、`ja.agent.run.waiting`、`ja.agent.turn`、`ja.agent.turn.duration` |
| 模型与 Token（4） | `ja.agent.model.call`、`ja.agent.model.duration`、`ja.agent.model.tokens`、`ja.agent.draft.reset` |
| 工具与未知结果（4） | `ja.agent.tool.call`、`ja.agent.tool.duration`、`ja.agent.tool.outcome.unknown`（**P1 告警**）、`ja.agent.tool.outcome.resolved` |
| HITL 审批与挂起（6） | `ja.agent.approval.requested`、`ja.agent.approval.resolved`、`ja.agent.approval.wait.duration`、`ja.agent.suspension.opened`、`ja.agent.suspension.resolved`、`ja.agent.suspension.wait.duration` |
| 治理与子任务（5） | `ja.agent.budget.updated`、`ja.agent.budget.cost`、`ja.agent.loop_guard.triggered`、`ja.agent.output.correction`、`ja.agent.subrun` |
| 上下文压缩（5） | `ja.agent.compactions.total`、`ja.agent.compactions.tokens.saved`、`ja.agent.compactions.duration`、`ja.agent.compactions.summary.tokens`、`ja.agent.context.utilization` |

## 4. 7 项 Micrometer Observation 与 OTel W3C 传播

开启 `tracingEnabled = true` 时记录 7 层嵌套 Observation：`ja.agent.run`、`ja.agent.turn`、`ja.agent.model`、`ja.agent.tool`、`ja.agent.approval`、`ja.agent.suspension`、`ja.agent.compaction`（附带 `gen_ai.*` 语义约定）。`OtelExecutionTraceBridge` 在虚拟线程间通过干净 `Context.root()` 恢复上游 Span 并向远端 MCP 注入 W3C `traceparent` / `tracestate`。
