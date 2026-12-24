---
title: 模型层、多协议适配与流式路由
description: 掌握 ja-ai 的 4 种原生线协议与 Mock、ModelEventSink、OkHttpTransportOptions、RetryDecision 与 PromptCachePolicy。
---

<!-- @author kongweiguang -->

Ja 的底层模型通信全部收敛在独立模块 **`ja-ai`** 中。它不依赖 `ja-agent-core`，也不依赖任何厂商 SDK（Maven Enforcer 显式禁止 `com.openai:*` 与 `com.anthropic:*`），你可以把它直接嵌入 Agent，也可以单独用作纯 Java 21 流式 LLM 客户端。

## 1. 支持的协议与 `ModelRef`

Ja 只内置 **4 种真实线路协议**（外加本地 `mock`）；厂商和网关不是独立的协议类型：

| `ModelApi` 常量值 | 内置 Provider 类 | 默认端点 | 适用场景 |
| --- | --- | --- | --- |
| `openai-completions` | `OpenAiCompletionsProvider` | `https://api.openai.com/v1/chat/completions` | OpenAI Chat Completions 及实现该协议的厂商/网关（如 DeepSeek、通义千问、Kimi、GLM、vLLM、Ollama） |
| `openai-responses` | `OpenAiResponsesProvider` | `https://api.openai.com/v1/responses` | OpenAI Responses API（原生思维链与工具调用） |
| `anthropic-messages` | `AnthropicMessagesProvider` | `https://api.anthropic.com/v1/messages` | Anthropic Claude（含 Extended Thinking 与缓存断点）及实现该协议的厂商/网关 |
| `google-gemini` | `GoogleGeminiProvider` | `https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse` | Google Gemini 原生流式协议（要求显式终态 `finishReason`，提前 EOF 报 `C0200`） |
| `mock` | `MockModelProvider` | `http://localhost/mock` | 本地零凭据确定性测试 |

```java
import io.github.kongweiguang.ja.ai.model.ModelCapabilities;
import io.github.kongweiguang.ja.ai.model.ModelRef;

// 4 种真实协议共享对称工厂：官方默认 / 自定义 baseUrl / 自定义 baseUrl + credentialId
ModelRef gpt = ModelRef.openAi("gpt-4.1-mini");
ModelRef gptResponses = ModelRef.openAiResponses("gpt-4.1");
ModelRef claude = ModelRef.anthropic("claude-sonnet-4-5");
ModelRef gemini = ModelRef.gemini("gemini-2.5-flash");

// 自定义厂商/网关：选择匹配协议并传入具体 baseUrl、匹配的模型名与凭据标识
ModelRef deepseekOpenAi = ModelRef.openAi("deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY")
        .withProvider("deepseek");
ModelRef deepseekAnthropic = ModelRef.anthropic(
                "deepseek-chat", "https://api.deepseek.com/anthropic", "DEEPSEEK_API_KEY")
        .withProvider("deepseek");

// 无凭据本地 Ollama / vLLM：显式清空 credentialId
ModelRef localOllama = ModelRef.openAi("qwen3", "http://localhost:11434")
        .withoutCredential()
        .withProvider("ollama");

// 自定义 Origin 默认使用 conservative()；确认网关支持视觉/原生 Schema 后显式开启
ModelRef customVision = deepseekOpenAi.withCapabilities(ModelCapabilities.openAiOfficialDefaults());
```

:::tip[按 Origin 自动选择兼容与能力声明]
4 种真实协议都遵循统一的 Origin 感知默认值：官方 HTTPS Origin 自动使用默认环境变量密钥标识（`OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`）、`CompatibilityProfile.standard()` 与官方 `ModelCapabilities`；自定义 Origin 默认 `credentialId = null`（除非显式传入）、`CompatibilityProfile.conservative()` 与 `ModelCapabilities.conservative()`。自定义 Origin 默认使用保守能力声明，确保结构化输出自动回退到稳定的 `TOOL_FALLBACK` 策略；确认能力后再通过 `.withCapabilities(...)` 显式开启。无凭据本地端点可调用 `.withoutCredential()` 显式清空 `credentialId`。

端点统一由 `ModelRouteSupport.resolveEndpoint(api, model, baseOrEndpoint)` 解析：未传时使用官方默认端点；传入版本化基址时追加对应资源路径；传入裸 Origin 或任意前缀时追加默认版本前缀与资源路径；已经是完整端点则保持原样（幂等），后缀冲突则快速失败。`.withEndpoint(URI)` 会清空 `credentialId` 并在 Origin 或 userinfo 变化时重新计算兼容配置与能力声明。
:::

## 2. 凭据解析（`CredentialResolver`）

`ModelRef` 永远只持有 `credentialId`，运行时通过 `CredentialResolver` 在发请求前动态解析密钥：

```java
import io.github.kongweiguang.ja.ai.spi.CredentialResolver;
import io.github.kongweiguang.ja.ai.spi.Credentials;
import java.util.Optional;

public class VaultCredentials {

    interface SecretVault {
        String getSecret(String credentialId);
    }

    CredentialResolver vaultFirst(SecretVault mySecretVault) {
        return Credentials.composite(
                credentialId -> Optional.ofNullable(mySecretVault.getSecret(credentialId)),
                Credentials.fromEnvironment());
    }
}
```

:::caution[安全红线]
HTTP 401/403 错误响应体会被传输层直接丢弃，日志与事件序列化器也会通过 `SensitiveDataSanitizer` 自动脱敏敏感字段。切勿在代码库或 `ModelRef` 中硬编码明文 API Key。
:::

## 3. 重试决策（`RetryDecision`）与主备故障转移

Ja 0.3.3 提供增强的 **`RetryPolicy.evaluate(RetryContext) -> RetryDecision`** 接口，自动尊重服务端 `Retry-After`、控制 `maxRetryAfterWait`、支持注入抖动函数，并严格约束在剩余 `deadline` 内：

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
import io.github.kongweiguang.ja.ai.model.AssistantMessage;
import io.github.kongweiguang.ja.ai.model.CompletionRequest;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import io.github.kongweiguang.ja.ai.spi.ModelProvider;
import io.github.kongweiguang.ja.ai.stream.AssistantMessageEvent;
import io.github.kongweiguang.ja.ai.stream.CancellationToken;
import io.github.kongweiguang.ja.ai.stream.EventStream;
import io.github.kongweiguang.ja.ai.stream.ModelEventSink;

public final class CustomProvider implements ModelProvider {
    private final String protocolId;
    private final ModelProvider delegate;

    public CustomProvider(String protocolId, ModelProvider delegate) {
        this.protocolId = protocolId;
        this.delegate = delegate;
    }

    @Override
    public String api() {
        return protocolId;
    }

    @Override
    public boolean supports(ModelRef model) {
        return protocolId.equals(model.api());
    }

    @Override
    public EventStream<AssistantMessageEvent, AssistantMessage> stream(
            CompletionRequest request,
            CancellationToken cancellation,
            ModelEventSink eventSink) {
        // 将内部适配器产生的事件按序转发给 eventSink，避免被 256 条有界订阅队列丢弃
        return delegate.stream(request, cancellation, eventSink);
    }
}
```

2 参数 `stream(request, cancel)` 默认方法仅委托给 `ModelEventSink.noop()`。

## 6. 协议重放细节：`thoughtSignature` 与 `EventStream`

- **可空 `ToolCall.thoughtSignature`**：用于 Gemini / Responses 等需要跨轮次原样回传推理签名的协议重放，框架会自动在发往前端用户 SSE 的载荷中剔除该内部字段，避免泄露或浪费带宽。
- **终态信号解耦**：`DefaultEventStream` 已将终态完成信号与 256 条历史事件缓冲解耦，晚到的订阅者不会再误触发 `SlowSubscriberException`。
- **提示词缓存（`PromptCachePolicy`）**：支持 `off()` / `auto(cacheKey)` / `ephemeral(cacheKey)` / `extended(cacheKey, retention)`。
- **协作式取消（`CancellationToken`）**：所有 HTTP/SSE、工具与摘要调用均接受显式 `CancellationToken`，配合 `RunBudget.deadline` / `maxActiveDuration` 在 `CALL_MODEL` 与摘要生成期间即时中断。
