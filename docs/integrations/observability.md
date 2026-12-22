<!-- @author kongweiguang -->

# 可观测性与追踪（`ja-agent-observability`）

`ja-agent-observability` 将 Ja 运行时的所有关键事件（全部 27 种 `AgentEvent`）自动转换为 **30 项低基数 Micrometer 指标**、**7 项 Micrometer `Observation`（附带 OpenTelemetry `gen_ai.*` 语义约定属性）**，并提供可选的 **W3C Trace Context 虚拟线程传播桥接（`OtelExecutionTraceBridge`）**。

核心设计原则：
- **严格低基数防时序爆炸**：绝不把 `sessionId`、`runId`、`userId`、`tenantId` 或任意自由工具名作为 Prometheus Metric Tag；所有 `provider`、`model`、`tool` 标签均经过可配置白名单收敛，未命中白名单的值统一归一为 `"other"`。
- **零侵入异常隔离**：观测订阅器内部捕获所有 `Throwable`，观测后端故障绝不会影响正常业务 Agent 执行。
- **零 `ThreadLocal` 污染**：Observation 父子关系通过 `observation.parentObservation(parent)` 显式串联，天然适配 JDK 21 虚拟线程并发与 HITL 跨段恢复。

## 1. 引入依赖与快速接入

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-observability</artifactId>
  <version>1.0.0</version>
</dependency>
```

> 若在 **Spring Boot** 或 **Solon** 中使用，只要 classpath 中引入了 `ja-agent-observability` 且容器中存在 `MeterRegistry`，Starter 会**自动装配** `ObservabilityMiddleware`（通过 `ja.agent.observability.*` 配置开关与白名单），无需手动注册！

### 纯 Java 编程式接入

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.observability.JaObservability;
import io.github.kongweiguang.ja.agent.observability.JaObservabilityOptions;
import io.github.kongweiguang.ja.agent.observability.ObservabilityMiddleware;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.observation.ObservationRegistry;
import java.util.Set;

// 1. 最简纯指标接入
AgentMiddleware simpleMetrics = JaObservability.middleware(meterRegistry);

// 2. 完整配置（开启百分位直方图、Observation 追踪与自定义低基数白名单）
JaObservabilityOptions options = JaObservabilityOptions.builder()
        .metricsEnabled(true)
        .tracingEnabled(true)
        .histogramEnabled(true)
        .allowedProviders(Set.of("openai", "anthropic", "deepseek", "google", "mock"))
        .allowedModels(Set.of("gpt-4.1-mini", "deepseek-chat", "claude-sonnet-4-5"))
        .allowedToolNames(Set.of("query_order", "refund_order", "read_skill", "read_file"))
        .build();

ObservabilityMiddleware observability = JaObservability.create(
        meterRegistry, observationRegistry, options);

AgentRuntime runtime = Ja.agent()
        .model(model)
        .middleware(observability)
        // 可选：当 classpath 存在 opentelemetry-api 时自动返回 OtelExecutionTraceBridge，否则安全降级 noop
        .traceBridge(JaObservability.otelTraceBridge())
        .build();
```

::: tip 进程重启后初始化等待中 Gauge
对于从数据库恢复的已挂起任务，启动时可查询待审批/挂起数量并调用 `observability.initializeWaitingRuns(initialCount)` 对齐 `ja.agent.run.waiting` Gauge 初始值。
:::

## 2. 全部 30 项 Micrometer 指标清单

### 运行与轮次指标（6 项）

| 指标名 | 类型 | 标签（低基数） | 说明 |
| --- | --- | --- | --- |
| `ja.agent.run` | Counter | `outcome` | 运行结束总次数 |
| `ja.agent.run.duration` | Timer | `outcome` | 运行总耗时（开启 `histogramEnabled` 后发布百分位直方图） |
| `ja.agent.run.active` | Gauge | 无 | 当前活跃执行中的运行数 |
| `ja.agent.run.waiting` | Gauge | 无 | 当前处于挂起等待状态的运行数 |
| `ja.agent.turn` | Counter | `outcome` | 推理轮次总计数 |
| `ja.agent.turn.duration` | Timer | `outcome` | 单轮推理总耗时 |

### 模型、Token 与草稿重置指标（4 项）

| 指标名 | 类型 | 标签（低基数） | 说明 |
| --- | --- | --- | --- |
| `ja.agent.model.call` | Counter | `provider`, `api`, `outcome` | 模型请求次数 |
| `ja.agent.model.duration` | Timer | `provider`, `api`, `outcome` | 模型请求耗时 |
| `ja.agent.model.tokens` | Counter | `provider`, `kind` | Token 累计用量（`kind`: `input` / `output` / `cache_read` / `cache_write` / `reasoning` / `total`） |
| `ja.agent.draft.reset` | Counter | `reason` | 重试或故障转移前的草稿重置次数（`timeout` / `model_fallback` / `aborted` / `retry` / `error` / `other`） |

### 工具执行与未知结果指标（4 项）

| 指标名 | 类型 | 标签（低基数） | 说明 |
| --- | --- | --- | --- |
| `ja.agent.tool.call` | Counter | `tool`, `outcome` | 工具执行次数（`tool` 经白名单收敛） |
| `ja.agent.tool.duration` | Timer | `tool`, `outcome` | 工具执行耗时 |
| `ja.agent.tool.outcome.unknown` | Counter | `tool` | 工具进入 `OUTCOME_UNKNOWN` 的次数（**强烈建议配置高优告警**） |
| `ja.agent.tool.outcome.resolved` | Counter | `disposition` | 人工/系统完成账本核对的次数（`confirm_succeeded` / `confirm_failed` / `authorize_retry` / `terminate_run`） |

### HITL 审批与统一挂起指标（6 项）

| 指标名 | 类型 | 标签（低基数） | 说明 |
| --- | --- | --- | --- |
| `ja.agent.approval.requested` | Counter | `tool` | 发起审批的工具调用计数 |
| `ja.agent.approval.resolved` | Counter | `decision` | 审批处理计数（`approve` / `answered` / `deny` / `expired` / `cancelled` / `other`） |
| `ja.agent.approval.wait.duration` | Timer | `decision` | 审批从打开到决策完成的等待耗时 |
| `ja.agent.suspension.opened` | Counter | `kind` | 挂起批开启计数（`approval` / `user_input` / `child_wait` / `other`） |
| `ja.agent.suspension.resolved` | Counter | `kind`, `decision` | 挂起子项解决计数 |
| `ja.agent.suspension.wait.duration` | Timer | `kind`, `decision` | 挂起等待耗时 |

### 治理、结构化输出与子任务指标（5 项）

| 指标名 | 类型 | 标签（低基数） | 说明 |
| --- | --- | --- | --- |
| `ja.agent.budget.updated` | Counter | `unknown_usage` | 预算账本更新次数（标识是否存在未上报 Token 用量的模型响应） |
| `ja.agent.budget.cost` | Counter (`major`) | `currency` | 累计估算费用（3 位小写 ISO 币种，如 `usd` / `cny`） |
| `ja.agent.loop_guard.triggered` | Counter | `action` | 死循环防护触发次数（`self_correct` / `warn` / `terminate` / `pause`） |
| `ja.agent.output.correction` | Counter | `strategy`, `reason` | 结构化输出自纠错计数（`schema_violation` / `json_syntax` / `decode_error` / `empty`） |
| `ja.agent.subrun` | Counter | `outcome` | 子任务结束计数 |

### 上下文占用与压缩指标（5 项）

| 指标名 | 类型 | 标签（低基数） | 说明 |
| --- | --- | --- | --- |
| `ja.agent.compactions.total` | Counter | `trigger`, `strategy`, `outcome` | 上下文压缩总次数（`trigger`: `manual`/`threshold`/`overflow`） |
| `ja.agent.compactions.tokens.saved` | Counter | `trigger`, `strategy` | 压缩累计节省的 Token 数 |
| `ja.agent.compactions.duration` | Timer | `trigger`, `strategy` | 压缩操作耗时 |
| `ja.agent.compactions.summary.tokens` | Counter | `trigger`, `strategy`, `kind` | 摘要生成消耗的 Token 数 |
| `ja.agent.context.utilization` | DistributionSummary | `source` | 上下文窗口占用率分布（`heuristic` / `calibrated` / `provider_plus_delta`） |

## 3. 7 项 Micrometer Observation 与 OpenTelemetry `gen_ai.*`

当 `tracingEnabled = true` 且提供了 Micrometer `ObservationRegistry`（例如 Spring Boot Actuator + Micrometer Tracing OTel Bridge）时，框架自动记录 7 层嵌套 Observation，并遵循 OpenTelemetry GenAI 语义约定：

| Observation / Span 名称 | 低基数 Key-Values | 高基数（仅 Span，不进 Metric） |
| --- | --- | --- |
| `ja.agent.run` | `gen_ai.operation.name=invoke_agent`, `outcome` | 无 |
| `ja.agent.turn` | `outcome` | 无 |
| `ja.agent.model` | `provider`, `api`, `model`, `gen_ai.system`, `gen_ai.request.model`, `gen_ai.operation.name=chat`, `gen_ai.response.finish_reasons`, `outcome` | `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens` |
| `ja.agent.tool` | `tool`, `gen_ai.tool.name`, `gen_ai.operation.name=execute_tool`, `outcome` | `gen_ai.tool.call.id` |
| `ja.agent.approval` | `kind=approval`, `outcome` | 无 |
| `ja.agent.suspension` | `kind`（或 `mixed`）, `outcome` | 无 |
| `ja.agent.compaction` | `trigger`, `gen_ai.operation.name=compaction`, `strategy`, `outcome`, `reason` / `recoverable` | 无 |

## 4. `OtelExecutionTraceBridge`：跨虚拟线程与 MCP 的 W3C 链路传播

`ja-agent-observability` 中 `opentelemetry-api` 是**可选依赖（optional）**。只要应用引入了 `io.opentelemetry:opentelemetry-api`，调用 `JaObservability.otelTraceBridge()` 即可启用 `OtelExecutionTraceBridge`：
- 在主线程捕获当前 OTel Context 到 `TraceContext(traceparent, tracestate, attributes)`；
- 在虚拟线程执行工具或回调前通过 `activate(TraceContext)` 从干净的 `Context.root()` 恢复上游 Span 上下文，杜绝线程池/虚拟线程复用导致的 Span 串链；
- 配合 `McpExtension` 自动向远端 MCP 服务注入 W3C `traceparent` / `tracestate` HTTP 请求头，实现“Web 入口 → Ja Run → 远端 MCP 工具”端到端分布式追踪。
