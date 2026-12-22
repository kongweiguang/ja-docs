<!-- @author kongweiguang -->

# 模型层、多协议适配与流式路由

Ja 的底层模型通信全部收敛在独立模块 **`ja-ai`** 中。它不依赖 `ja-agent-core`，也不依赖任何厂商 SDK（Maven Enforcer 显式禁止 `com.openai:*` 与 `com.anthropic:*`），你可以把它直接嵌入 Agent，也可以单独用作纯 Java 21 流式 LLM 客户端。

## 1. 支持的协议与 `ModelRef`

`ModelRef` 是一个不可变 Record，描述“用哪个协议、连哪个端点、读哪把凭据、支持哪些能力”：

```java
public record ModelRef(
        String provider,                  // 逻辑厂商名，如 "openai" / "deepseek" / "anthropic" / "google"
        String model,                     // 模型 ID，如 "gpt-4.1-mini"
        String api,                       // 协议常量（ModelApi.*）
        URI endpoint,                     // 完整请求地址
        String credentialId,              // 凭据键名（绝不放明文密钥）
        CompatibilityProfile compatibility,
        ModelCapabilities capabilities
)
```

### 内置 5 大协议适配（`ModelApi`）

| `ModelApi` 常量值 | 内置 Provider 类 | 默认端点 | 适用厂商 |
| --- | --- | --- | --- |
| `openai-completions` | `OpenAiCompletionsProvider` | `https://api.openai.com/v1/chat/completions` | OpenAI、DeepSeek、通义千问、Kimi、GLM、vLLM、Ollama 及各类 OpenAI 兼容网关 |
| `openai-responses` | `OpenAiResponsesProvider` | `https://api.openai.com/v1/responses` | OpenAI Responses API（原生思维链与工具调用） |
| `anthropic-messages` | `AnthropicMessagesProvider` | `https://api.anthropic.com/v1/messages` | Anthropic Claude（含 Extended Thinking 与显式 Prompt Cache 断点） |
| `google-gemini` | `GoogleGeminiProvider` | `https://generativelanguage.googleapis.com/v1beta/models/{id}:streamGenerateContent?alt=sse` | Google Gemini 原生流式协议 |
| `mock` | `MockModelProvider` | `http://localhost/mock` | 本地零凭据确定性测试 |

### 快捷工厂与自定义能力声明

```java
import io.github.kongweiguang.ja.ai.model.ModelCapabilities;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import java.net.URI;

// 1. 官方协议快捷工厂
ModelRef gpt = ModelRef.openAi("gpt-4.1-mini");
ModelRef gptResponses = ModelRef.openAiResponses("gpt-4.1");
ModelRef claude = ModelRef.anthropic("claude-sonnet-4-5");
ModelRef gemini = ModelRef.gemini("gemini-2.5-flash");

// 2. DeepSeek / 自建网关（传入 baseUrl 会自动补齐 /chat/completions）
ModelRef deepseek = ModelRef.openAiCompatible(
        "deepseek",
        "deepseek-chat",
        "https://api.deepseek.com/v1",
        "DEEPSEEK_API_KEY");

// 3. 若某个 OpenAI 兼容网关支持原生 JSON Schema 或视觉输入，可按需放宽能力声明
ModelRef customVision = deepseek.withCapabilities(ModelCapabilities.openAiOfficialDefaults());

// 4. 私有代理地址覆盖
ModelRef proxiedGemini = ModelRef.gemini("gemini-2.5-pro", URI.create("https://gemini-proxy.internal/v1beta"));
```

::: tip 为什么 `openAiCompatible(...)` 默认使用保守能力？
不同兼容网关对 `response_format: json_schema`、图片/PDF 多模态及思考参数的支持参差不齐。`ModelRef.openAiCompatible(...)` 默认使用 `ModelCapabilities.openAiCompatibleConservative()`，确保结构化输出自动回退到稳定的 `TOOL_FALLBACK` 策略；确认网关支持后再通过 `.withCapabilities(...)` 显式开启。
:::

## 2. 凭据解析（`CredentialResolver`）

`ModelRef` 永远只持有 `credentialId`，运行时通过 `CredentialResolver` 在发请求前动态解析密钥：

```java
import io.github.kongweiguang.ja.ai.spi.CredentialResolver;
import io.github.kongweiguang.ja.ai.spi.Credentials;
import java.util.Map;
import java.util.Optional;

// 1. 默认：从环境变量读取（System.getenv(credentialId)）
CredentialResolver env = Credentials.fromEnvironment();

// 2. 组合解析器：优先查公司密钥中心/KMS，未命中时回退到环境变量
CredentialResolver vaultFirst = Credentials.composite(
        credentialId -> Optional.ofNullable(mySecretVault.getSecret(credentialId)),
        Credentials.fromEnvironment());

// 3. 测试环境内存映射
CredentialResolver inMemory = Credentials.ofMap(Map.of(
        "DEEPSEEK_API_KEY", "sk-test-xxx"));

AgentRuntime runtime = Ja.agent()
        .model(deepseek)
        .credentialResolver(vaultFirst)
        .build();
```

::: warning 安全红线
HTTP 401/403 错误响应体会被传输层直接丢弃，日志与事件序列化器也会通过 `SensitiveDataSanitizer` 自动脱敏 `apiKey`、`authorization`、`token`、`secret`、`password` 等敏感字段，但仍严禁在代码库或 `ModelRef` 中硬编码明文 API Key。
:::

## 3. 重试策略与多模型故障转移

### 指数退避重试（`RetryPolicy`）

网络抖动、429 限流或 5xx 临时故障由 `RetryPolicy` 控制：

```java
import io.github.kongweiguang.ja.ai.spi.RetryPolicy;
import java.time.Duration;

// 最多尝试 3 次，初始退避 300ms，上限 10s（自动尊重服务端 Retry-After 响应头）
RetryPolicy retry = RetryPolicy.exponential(3, Duration.ofMillis(300), Duration.ofSeconds(10));
```

### 主备故障转移（`ModelRouter` / `FallbackModelRouter`）

当你在 `RunProfile` 中配置了 `candidateModels`，`FallbackModelRouter` 会按顺序依次尝试主模型与候选模型：

```java
import io.github.kongweiguang.ja.agent.profile.RunProfile;
import io.github.kongweiguang.ja.ai.spi.FallbackModelRouter;

RunProfile resilientProfile = RunProfile.builder("support", ModelRef.openAi("gpt-4.1-mini"))
        .addCandidateModel(ModelRef.anthropic("claude-sonnet-4-5"))
        .addCandidateModel(ModelRef.gemini("gemini-2.5-flash"))
        .build();

AgentRuntime runtime = Ja.agent()
        .profile(resilientProfile)
        .modelRouter(FallbackModelRouter.bounded(3))
        .build();
```

**严格的故障转移门控（防半截拼凑）**：
`FallbackModelRouter.canFailover(error, visibleOutputEmitted)` 遵循两条铁律：
1. **已产生可见输出（`visibleOutputEmitted == true`）时绝不静默切换模型**，避免前半句是模型 A、后半句变成模型 B；若引擎允许草稿回滚，会先发出 `AgentEvent.DraftReset` 通知前端清空当前草稿。
2. 仅对 `RATE_LIMITED`、`NETWORK_TIMEOUT`、`PROVIDER_NOT_FOUND` 及可重试/5xx `PROVIDER_ERROR` 触发故障转移；参数错误（400）或鉴权错误（401/403）会立即暴露，不做无效切换。

## 4. `OkHttpTransport` 与自定义传输层

`ja-ai` 底层采用 **OkHttp 4.12.0**（`OkHttpTransport`），默认连接超时 `10s`、读取超时 `120s`、写入超时 `30s`、连接池 `5` 连接 / `5m` 保活，并显式关闭 `retryOnConnectionFailure(false)`（重试统一交给 `RetryPolicy` 管控）。

需要配置企业代理、双向 TLS（mTLS）或复用全局连接池时，可传入自定义 `OkHttpClient`：

```java
import io.github.kongweiguang.ja.ai.http.OkHttpTransport;
import io.github.kongweiguang.ja.ai.json.JacksonJsonCodec;
import io.github.kongweiguang.ja.ai.spi.Credentials;
import io.github.kongweiguang.ja.ai.spi.ProviderRegistry;
import io.github.kongweiguang.ja.ai.spi.RetryPolicy;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.time.Duration;
import okhttp3.OkHttpClient;

OkHttpClient client = new OkHttpClient.Builder()
        .proxy(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("proxy.corp.local", 8080)))
        .connectTimeout(Duration.ofSeconds(15))
        .readTimeout(Duration.ofMinutes(3))
        .retryOnConnectionFailure(false)
        .build();

// 传入外部 OkHttpClient 时，所有权归调用方，transport.close() 不会关闭该 client
OkHttpTransport transport = new OkHttpTransport(client);
ProviderRegistry registry = ProviderRegistry.createDefault(
        transport, new JacksonJsonCodec(), Credentials.fromEnvironment(), RetryPolicy.none());
```

::: warning 资源关闭提醒
`HttpTransport` 接口本身不继承 `AutoCloseable`，而实现类 `OkHttpTransport` 实现了 `AutoCloseable`。如果你通过 `new OkHttpTransport()` 创建了内部托管连接池，请保留 `OkHttpTransport` 引用并在应用退出时关闭它（Spring Boot 与 Solon Starter 会自动处理）。
:::

## 5. 消息模型与流式事件体系

### 统一消息与内容块

`Message` 与 `ContentBlock` 全部采用 Java 21 `sealed interface` 建模，天然支持穷尽 `switch` 模式匹配：

```text
Message (sealed)
├── SystemMessage      (content, sections, timestamp)
├── UserMessage        (List<ContentBlock>, timestamp)
├── AssistantMessage   (List<ContentBlock>, api, provider, model, responseId, usage, stopReason, duration)
└── ToolResultMessage  (toolCallId, toolName, List<ContentBlock>, isError, duration)

ContentBlock (sealed)
├── TextContent        (text, textSignature)
├── ThinkingContent    (thinking, thinkingSignature, redacted)
├── ToolCall           (id, name, JsonObject arguments, argumentsError)
└── AttachmentContent  (sealed)
    ├── ImageContent     (base64Data, mimeType)
    └── DocumentContent  (base64Data, mimeType, fileName)
```

### 有界背压 `EventStream` 与 12 种 `AssistantMessageEvent`

每次底层模型流式调用都会返回一个 `EventStream<AssistantMessageEvent, AssistantMessage>`：
- **每个订阅者独立有界缓冲队列**：慢消费者触发 `SlowSubscriberException` 隔离退出，绝不拖慢网络读取或阻塞其他订阅者；
- **完整 12 种增量事件**：`Start`、`TextStart` / `TextDelta` / `TextEnd`、`ThinkingStart` / `ThinkingDelta` / `ThinkingEnd`、`ToolCallStart` / `ToolCallDelta` / `ToolCallEnd`、`Done`、`Error`；
- **流式工具身份强校验**：严格校验分片归属的 `contentIndex` 与 `toolCallId`，防止残缺分片污染工具调用参数。

### 提示词缓存（`PromptCachePolicy`）

针对长系统提示词、大量工具定义和多轮历史，可以开启 `PromptCachePolicy` 降低首字延迟和 Token 成本（Anthropic 自动添加缓存断点，OpenAI / 兼容网关透传缓存键与保留策略）：

```java
import io.github.kongweiguang.ja.agent.context.PromptCachePolicy;

AgentRuntime runtime = Ja.agent()
        .model(ModelRef.anthropic("claude-sonnet-4-5"))
        .promptCachePolicy(PromptCachePolicy.auto()) // 或 off() / ephemeral() / extended()
        .build();
```

## 6. 协作式取消（`CancellationToken`）

所有 HTTP 请求、SSE 流、工具执行和摘要生成都接受显式 `CancellationToken`，可在任意阶段即时中断并释放底层 Socket 与虚拟线程：

```java
import io.github.kongweiguang.ja.ai.stream.CancellationTokenSource;

try (CancellationTokenSource cts = new CancellationTokenSource()) {
    // 创建联动子令牌：父令牌取消时自动级联取消所有子操作
    try (CancellationTokenSource child = cts.createLinkedChild()) {
        // 触发取消
        cts.cancel("request timeout");
    }
}
```
