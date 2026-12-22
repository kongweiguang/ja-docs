<!-- @author kongweiguang -->

# Micrometer 可观测性

上线后你需要知道：每秒跑了多少个任务、哪个模型最慢、花了多少 token、有多少运行正卡在人工审批。引入 `ja-agent-observability` 就能把这些事件自动转成 Micrometer 指标和可选的 `Observation` 追踪。

## 1. 添加依赖

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-observability</artifactId>
  <version>0.3.0</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-observability:0.3.0")
}
```

:::

## 2. 接入方式

- **Spring Boot / Solon Starter**：只要 classpath 上有 `ja-agent-observability` 且容器里存在 `MeterRegistry` Bean，Starter 会**自动挂载**，无需手写代码。
- **纯 Java 应用**：直接挂进 middleware：

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.observability.JaObservability;
import io.github.kongweiguang.ja.observability.JaObservabilityOptions;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.observation.ObservationRegistry;

// 只要指标
AgentRuntime runtime = Ja.agent()
        .model(model)
        .middleware(JaObservability.middleware(meterRegistry))
        .build();

// 同时开启指标 + Observation 追踪
AgentRuntime tracedRuntime = Ja.agent()
        .model(model)
        .middleware(JaObservability.middleware(
                meterRegistry, observationRegistry, JaObservabilityOptions.defaults()))
        .build();
```

## 3. 核心指标（`ja.agent.*`）

| 指标名 | 含义 |
| --- | --- |
| `ja.agent.run` / `ja.agent.run.duration` | run 终态计数与实际执行耗时（不包含等待审批的时间） |
| `ja.agent.run.active` / `ja.agent.run.waiting` | 当前正在执行、等待人工审批的 gauge |
| `ja.agent.turn` / `ja.agent.turn.duration` | 每一轮推理的计数与耗时 |
| `ja.agent.model.call` / `duration` / `tokens` | 模型调用次数、耗时及 token 用量 |
| `ja.agent.tool.call` / `ja.agent.tool.duration` | 工具调用结果与耗时 |
| `ja.agent.approval.requested` / `resolved` / `wait.duration` | 审批发起、决策与等待耗时 |
| `ja.agent.output.correction` | 结构化输出触发自纠错的次数 |
| `ja.agent.subrun` | 子任务终态计数 |

## 4. 控制标签基数

`provider`、`model`、`tool` 等标签都会经过 allowlist 归一化（不在列表里的统一归为 `other`）；`sessionId`、`tenantId`、原始报错和提示词正文**永远不会**写入指标标签，防止打爆 Prometheus。

在 Starter 中通过 `ja.agent.observability.*` 配置开关与白名单。监控组件本身异常会被隔离在中间件内部，不会影响 Agent 主流程。

[Spring Boot 集成](/guide/spring-boot) · [Solon 集成](/guide/solon) · [上生产指南](/reference/production-guide)
