---
title: Models & Streaming
description: Master ja-ai's four native wire protocols plus Mock, ModelEventSink, OkHttpTransportOptions, RetryDecision, and PromptCachePolicy.
---

<!-- @author kongweiguang -->

Ja converges all model wire communication in the standalone **`ja-ai`** module. It has zero dependency on `ja-agent-core` or vendor SDKs (Maven Enforcer explicitly bans `com.openai:*` and `com.anthropic:*`). You can embed it inside an Agent or use it standalone as a pure Java 21 streaming LLM client.

## 1. Protocols & `ModelRef`

Ja ships **four real wire protocols** plus the local `mock`; vendors and gateways are not separate protocol types:

| `ModelApi` constant | Built-in provider class | Default endpoint | Scope |
| --- | --- | --- | --- |
| `openai-completions` | `OpenAiCompletionsProvider` | `https://api.openai.com/v1/chat/completions` | OpenAI Chat Completions and compatible vendors/gateways (e.g. DeepSeek, Qwen, Kimi, GLM, vLLM, Ollama) |
| `openai-responses` | `OpenAiResponsesProvider` | `https://api.openai.com/v1/responses` | OpenAI Responses API (native reasoning and tool calls) |
| `anthropic-messages` | `AnthropicMessagesProvider` | `https://api.anthropic.com/v1/messages` | Anthropic Claude (Extended Thinking and cache breakpoints) and compatible vendors/gateways |
| `google-gemini` | `GoogleGeminiProvider` | `https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse` | Google Gemini native streaming protocol (requires explicit terminal `finishReason`; premature EOF reports `C0200`) |
| `mock` | `MockModelProvider` | `http://localhost/mock` | Local zero-credential deterministic tests |

```java
import io.github.kongweiguang.ja.ai.model.ModelCapabilities;
import io.github.kongweiguang.ja.ai.model.ModelRef;

// All four real protocols share symmetric factories: official default / custom baseUrl / baseUrl + credentialId
ModelRef gpt = ModelRef.openAi("gpt-4.1-mini");
ModelRef gptResponses = ModelRef.openAiResponses("gpt-4.1");
ModelRef claude = ModelRef.anthropic("claude-sonnet-4-5");
ModelRef gemini = ModelRef.gemini("gemini-2.5-flash");

// Custom vendors/gateways just pick the matching protocol and pass a concrete baseUrl, matching model name, and credentialId
ModelRef deepseekOpenAi = ModelRef.openAi("deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY")
        .withProvider("deepseek");
ModelRef deepseekAnthropic = ModelRef.anthropic(
                "deepseek-chat", "https://api.deepseek.com/anthropic", "DEEPSEEK_API_KEY")
        .withProvider("deepseek");

// Keyless local Ollama / vLLM: explicitly clear credentialId
ModelRef localOllama = ModelRef.openAi("qwen3", "http://localhost:11434")
        .withoutCredential()
        .withProvider("ollama");

// Custom origins default to conservative(); opt in explicitly once gateway vision/native schema support is verified
ModelRef customVision = deepseekOpenAi.withCapabilities(ModelCapabilities.openAiOfficialDefaults());
```

:::tip[Origin-aware compatibility and capability defaults]
All four real protocols share origin-aware defaults: official HTTPS origins get the default env key ID (`OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`), `CompatibilityProfile.standard()`, and official `ModelCapabilities`; custom origins get `credentialId = null` (unless explicitly supplied), `CompatibilityProfile.conservative()`, and `ModelCapabilities.conservative()`. Conservative capabilities ensure structured output safely falls back to `TOOL_FALLBACK` until you explicitly opt in with `.withCapabilities(...)`. Keyless local endpoints can chain `.withoutCredential()` to clear `credentialId` explicitly.

Endpoints are resolved uniformly by `ModelRouteSupport.resolveEndpoint(api, model, baseOrEndpoint)`: missing input uses the official default; a versioned base appends the resource path; a bare origin or arbitrary prefix appends the default version prefix and resource path; an already-complete endpoint is kept as-is (idempotent); conflicting suffixes fail fast. `.withEndpoint(URI)` clears `credentialId` and recomputes compatibility/capabilities when the origin or userinfo changes.
:::

## 2. Credential Resolution (`CredentialResolver`)

`ModelRef` holds only a `credentialId`; the runtime resolves the secret dynamically via `CredentialResolver` right before sending a request:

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

:::caution[Security Red Line]
HTTP 401/403 response bodies are discarded directly by the transport layer, and logs/event serializers recursively redact secrets via `SensitiveDataSanitizer`. Never hardcode plaintext API keys in source code or `ModelRef`.
:::

## 3. Retry Decisions (`RetryDecision`) & Failover Routing

Ja 0.3.3 ships an enhanced **`RetryPolicy.evaluate(RetryContext) -> RetryDecision`** SPI that honors server `Retry-After` headers, caps `maxRetryAfterWait`, supports injectable jitter, and stays strictly inside the remaining `deadline`:

```java
import io.github.kongweiguang.ja.ai.spi.RetryPolicy;
import java.time.Duration;

RetryPolicy retry = RetryPolicy.exponential(3, Duration.ofMillis(300), Duration.ofSeconds(10));
```

When `candidateModels` are configured on a `RunProfile`, `FallbackModelRouter` fails over to the next candidate on retryable errors (`RATE_LIMITED` / `NETWORK_TIMEOUT` / `PROVIDER_NOT_FOUND` / retryable 5xx `PROVIDER_ERROR`) as long as **zero visible output has been emitted (`visibleOutputEmitted == false`)**, emitting `AgentEvent.DraftReset` if draft rollback is allowed.

## 4. `OkHttpTransportOptions` & Custom Transport

`ja-ai` uses **OkHttp 4.12.0** (`OkHttpTransport`) configured through **`OkHttpTransportOptions.defaults()`**:

| Option | Default | Spring / Solon Property |
| --- | --- | --- |
| `connectTimeout` | `10s` | `ja.agent.http.connect-timeout` |
| `readTimeout` | `120s` | `ja.agent.http.read-timeout` |
| `writeTimeout` | `30s` | `ja.agent.http.write-timeout` |
| `callTimeout` | `null` (unbounded) | `ja.agent.http.call-timeout` |
| `maxRequests` | `128` | `ja.agent.http.max-requests` |
| `maxRequestsPerHost` | `64` | `ja.agent.http.max-requests-per-host` |
| `maxIdleConnections` | `16` | `ja.agent.http.max-idle-connections` |
| `keepAliveDuration` | `5m` | `ja.agent.http.keep-alive-duration` |

```java
import io.github.kongweiguang.ja.ai.http.OkHttpTransport;
import io.github.kongweiguang.ja.ai.http.OkHttpTransportOptions;

OkHttpTransportOptions opts = OkHttpTransportOptions.defaults();
try (OkHttpTransport transport = new OkHttpTransport(opts)) {
    // Close explicitly when done; note HttpTransport itself does not extend AutoCloseable
}
```

## 5. Custom `ModelProvider` & `ModelEventSink`

When implementing a custom `ModelProvider` for an internal LLM gateway, **always override the 3-argument overload**:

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
        // Forward ordered events from the internal adapter to eventSink so they never drop behind the 256-item subscriber buffer
        return delegate.stream(request, cancellation, eventSink);
    }
}
```

The 2-arg `stream(request, cancel)` default method delegates with `ModelEventSink.noop()`.

## 6. Protocol Replay Details: `thoughtSignature` & `EventStream`

- **Nullable `ToolCall.thoughtSignature`**: carries provider reasoning signatures across turns for Gemini / Responses replay; automatically stripped from user-facing SSE payloads to avoid leaks and wasted bandwidth.
- **Decoupled terminal signal**: `DefaultEventStream` decouples terminal completion from the 256-entry history buffer so late subscribers never falsely hit `SlowSubscriberException`.
- **Prompt caching (`PromptCachePolicy`)**: supports `off()` / `auto(cacheKey)` / `ephemeral(cacheKey)` / `extended(cacheKey, retention)`.
- **Cooperative cancellation (`CancellationToken`)**: every HTTP/SSE, tool, and summary call accepts an explicit `CancellationToken` integrated with `RunBudget.deadline` / `maxActiveDuration` for immediate interruption during `CALL_MODEL` and compaction.
