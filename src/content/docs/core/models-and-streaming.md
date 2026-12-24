---
title: 模型层、多协议适配与流式路由
description: 掌握 ja-ai 的 5 大原生流式协议、ModelEventSink、OkHttpTransportOptions、RetryDecision 与 PromptCachePolicy。
---

<!-- @author kongweiguang -->

Ja 的底层模型通信全部收敛在独立模块 **`ja-ai`** 中。它不依赖 `ja-agent-core`，也不依赖任何厂商 SDK（Maven Enforcer 显式禁止 `com.openai:*` 与 `com.anthropic:*`），你可以把它直接嵌入 Agent，也可以单独用作纯 Java 21 流式 LLM 客户端。

## 1. 支持的协议与 `ModelRef`

| `ModelApi` 常量值 | 内置 Provider 类 | 默认端点 | 适用厂商 |
| --- | --- | --- | --- |
| `openai-completions` | `OpenAiCompletionsProvider` | `https://api.openai.com/v1/chat/completions` | OpenAI、DeepSeek、通义千问、Kimi、GLM、vLLM、Ollama 及兼容网关 |
| `openai-responses` | `OpenAiResponsesProvider` | `https://api.openai.com/v1/responses` | OpenAI Responses API（原生思维链与工具调用） |
| `anthropic-messages` | `AnthropicMessagesProvider` | `https://api.anthropic.com/v1/messages` | Anthropic Claude（含 Extended Thinking 与缓存断点） |
| `google-gemini` | `GoogleGeminiProvider` | `https://generativelanguage.googleapis.com/v1beta/models/{id}:streamGenerateContent?alt=sse` | Google Gemini 原生流式协议（要求显式终态 `finishReason`，提前 EOF 报 `C0200`） |
| `mock` | `MockModelProvider` | `http://localhost/mock` | 本地零凭据确定性测试 |

```java
import io.github.kongweiguang.ja.ai.model.ModelCapabilities;
import io.github.kongweiguang.ja.ai.model.ModelRef;

ModelRef gpt = ModelRef.openAi("gpt-4.1-mini");
ModelRef gptResponses = ModelRef.openAiResponses("gpt-4.1");
ModelRef claude = ModelRef.anthropic("claude-sonnet-4-5");
ModelRef gemini = ModelRef.gemini("gemini-2.5-flash");
ModelRef deepseek = ModelRef.openAiCompatible(
        "deepseek", "deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY");
ModelRef customVision = deepseek.withCapabilities(ModelCapabilities.openAiOfficialDefaults());
```

:::tip[为什么 `openAiCompatible(...)` 默认使用保守能力？]
不同兼容网关对 `response_format: json_schema`、图片/PDF 多模态及思考参数的支持参差不齐。`ModelRef.openAiCompatible(...)` 默认使用保守能力声明，确保结构化输出自动回退到稳定的 `TOOL_FALLBACK` 策略；确认网关支持后再通过 `.withCapabilities(...)` 显式开启。
:::

## 2. 凭据解析（`CredentialResolver`）

`ModelRef` 永远只持有 `credentialId`，运行时通过 `CredentialResolver` 在发请求前动态解析密钥：

```java
import io.github.kongweiguang.ja.ai.spi.CredentialResolver;
import io.github.kongweiguang.ja.ai.spi.Credentials;
import java.util.Optional;

CredentialResolver vaultFirst = Credentials.composite(
        credentialId -> Optional.ofNullable(mySecretVault.getSecret(credentialId)),
        Credentials.fromEnvironment());
```

:::caution[安全红线]
HTTP 401/403 错误响应体会被传输层直接丢弃，日志与事件序列化器也会通过 `SensitiveDataSanitizer` 自动脱敏敏感字段。切勿在代码库或 `ModelRef` 中硬编码明文 API Key。
:::

## 3. 重试决策（`RetryDecision`）与主备故障转移

Ja 1.0 提供增强的 **`RetryPolicy.evaluate(RetryContext) -> RetryDecision`** 接口，自动尊重服务端 `Retry-After`、控制 `maxRetryAfterWait`、支持注入抖动函数，并严格约束在剩余 `deadline` 内：

```java
import io.github.kongweiguang.ja.ai.spi.RetryPolicy;
import java.time.Duration;

RetryPolicy retry = RetryPolicy.exponential(3, Duration.ofMillis(300), Duration.ofSeconds(10));
```

当你在 `RunProfile` 中配置了 `candidateModels`，`FallbackModelRouter` 会在**未产生可见输出（`visibleOutputEmitted == false`）**且遇到可故障转移错误（`RATE_LIMITED` / `NETWORK_TIMEOUT` / `PROVIDER_NOT_FOUND` / 可重试 5xx `PROVIDER_ERROR`）时切换候选模型；若引擎允许草稿回滚，会先发出 `AgentEvent.DraftReset`。

## 4. `OkHttpTransportOptions` 与自定义传输层

`ja-ai` 底层采用 **OkHttp 4.12.0**（`OkHttpTransport`），通过 **`OkHttpTransportOptions.defaults()`** 统一管理连接与并发参数：

| 参数 | 默认值 | Spring / Solon 属性 |
| --- | --- | --- |
| `connectTimeout` | `10s` | `ja.agent.http.connect-timeout` |
| `readTimeout` | `120s` | `ja.agent.http.read-timeout` |
| `writeTimeout` | `30s` | `ja.agent.http.write-timeout` |
| `callTimeout` | `null`（不设总上限） | `ja.agent.http.call-timeout` |
| `maxRequests` | `128` | `ja.agent.http.max-requests` |
| `maxRequestsPerHost` | `64` | `ja.agent.http.max-requests-per-host` |
| `maxIdleConnections` | `16` | `ja.agent.http.max-idle-connections` |
| `keepAliveDuration` | `5m` | `ja.agent.http.keep-alive-duration` |

```java
import io.github.kongweiguang.ja.ai.http.OkHttpTransport;
import io.github.kongweiguang.ja.ai.http.OkHttpTransportOptions;

OkHttpTransportOptions opts = OkHttpTransportOptions.defaults();
try (OkHttpTransport transport = new OkHttpTransport(opts)) {
    // 使用完毕后显式关闭；注意 HttpTransport 接口本身不继承 AutoCloseable
}
```

## 5. 自定义 `ModelProvider` 与 `ModelEventSink`

如果你需要对接公司内部私有 LLM 协议并实现自定义 `ModelProvider`，**务必重写 3 参数重载**：

```java
@Override
public EventStream<AssistantMessageEvent, AssistantMessage> stream(
        CompletionRequest request,
        CancellationToken cancellation,
        ModelEventSink eventSink) {
    // 直接向 eventSink 发送内部模型生命周期事件，避免被 256 条有界订阅队列丢弃
}
```

2 参数 `stream(request, cancel)` 默认方法仅委托给 `ModelEventSink.noop()`。

## 6. 协议重放细节：`thoughtSignature` 与 `EventStream`

- **可空 `ToolCall.thoughtSignature`**：用于 Gemini / Responses 等需要跨轮次原样回传推理签名的协议重放，框架会自动在发往前端用户 SSE 的载荷中剔除该内部字段，避免泄露或浪费带宽。
- **终态信号解耦**：`DefaultEventStream` 已将终态完成信号与 256 条历史事件缓冲解耦，晚到的订阅者不会再误触发 `SlowSubscriberException`。
- **提示词缓存（`PromptCachePolicy`）**：支持 `off()` / `auto()` / `ephemeral()` / `extended()`。
- **协作式取消（`CancellationToken`）**：所有 HTTP/SSE、工具与摘要调用均接受显式 `CancellationToken`，配合 `RunBudget.deadline` / `maxActiveDuration` 在 `CALL_MODEL` 与摘要生成期间即时中断。
