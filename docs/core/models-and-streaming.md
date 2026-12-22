<!-- @author kongweiguang -->

# 模型路由与流式协议

Ja 用 `ModelRef` 描述「调哪个接口、哪个模型、用哪个凭据 ID」，业务代码不直接碰供应商 SDK，也不把明文 API Key 写进配置对象。

## 切换模型供应商

内置三个原生 SSE 协议适配器（OpenAI Completions、OpenAI Responses、Anthropic Messages）和一个零凭据 `mock` 适配器：

::: code-group

```java [DeepSeek / 兼容网关]
// 只要兼容 OpenAI Chat Completions，都可以用 openAiCompatible
// baseUrl 会自动补 /chat/completions（传入完整路径时不会重复拼接）
ModelRef deepseek = ModelRef.openAiCompatible(
        "deepseek",
        "deepseek-chat",
        "https://api.deepseek.com/v1",
        "DEEPSEEK_API_KEY");
```

```java [OpenAI]
// Chat Completions 协议，读取 OPENAI_API_KEY
ModelRef gpt = ModelRef.openAi("gpt-4.1-mini");

// Responses API 协议，读取 OPENAI_API_KEY
ModelRef gptResponses = ModelRef.openAiResponses("gpt-4.1-mini");
```

```java [Anthropic Claude]
// Messages 协议，读取 ANTHROPIC_API_KEY
ModelRef claude = ModelRef.anthropic("claude-sonnet-4-5");
```

```java [本地 Ollama / vLLM]
ModelRef local = ModelRef.openAiCompatible(
        "ollama",
        "qwen2.5",
        "http://localhost:11434/v1",
        "OLLAMA_API_KEY");
```

```java [单元测试 Mock]
ModelRef mock = ModelRef.mock("unit-test");
```

:::

| 工厂方法 | 协议标识（`api`） | 默认读取的凭据 ID |
| --- | --- | --- |
| `ModelRef.openAi(model)` | `openai-completions` | `OPENAI_API_KEY` |
| `ModelRef.openAiResponses(model)` | `openai-responses` | `OPENAI_API_KEY` |
| `ModelRef.anthropic(model)` | `anthropic-messages` | `ANTHROPIC_API_KEY` |
| `ModelRef.openAiCompatible(provider, model, baseUrl, credId)` | `openai-completions` | 你传入的 `credId` |
| `ModelRef.mock(model)` | `mock` | 无 |

## 自定义凭据解析（`CredentialResolver`）

默认从环境变量读取凭据（`Credentials.fromEnvironment()`）。如果密钥放在 Vault、Nacos 或 KMS 里，只需实现一个函数式接口：

```java
import io.github.kongweiguang.ja.ai.domain.spi.CredentialResolver;
import io.github.kongweiguang.ja.ai.domain.spi.Credentials;
import java.util.Optional;

CredentialResolver resolver = credentialId ->
        Optional.ofNullable(secretManager.getSecret(credentialId));

// 也可以组合多个来源：先查 KMS，再回退环境变量
CredentialResolver chained = Credentials.composite(resolver, Credentials.fromEnvironment());

AgentRuntime runtime = Ja.agent()
        .model(model)
        .credentialResolver(chained)
        .build();
```

解析出来的密钥只用于构造 HTTP 请求头，不会写入 `ModelRef`、事件流、日志或异常信息。

## 消费流式事件（`EventStream`）

每次 `prompt(...)` 都会返回一个 `AgentRun`，通过 `run.events()` 获取 `EventStream<AgentEvent, AgentResult>`。订阅时会**先回放保留的历史事件，再无缝接续实时事件**：

```java
import io.github.kongweiguang.ja.agent.domain.event.AgentEvent;
import io.github.kongweiguang.ja.ai.domain.stream.AssistantMessageEvent;

try (AutoCloseable sub = run.events().onEvent(sequenced -> {
    long seq = sequenced.sequence(); // 单调递增序号，适合做断线重连游标
    switch (sequenced.event()) {
        case AgentEvent.MessageDelta delta -> {
            switch (delta.delta()) {
                case AssistantMessageEvent.TextDelta t -> System.out.print(t.delta());
                case AssistantMessageEvent.ThinkingDelta th -> System.out.print(th.delta());
                case AssistantMessageEvent.ToolCallEnd tc ->
                        System.out.println("\n[准备调用] " + tc.toolCall().name());
                default -> {
                }
            }
        }
        case AgentEvent.ToolExecutionStart start ->
                System.out.println("[执行中] " + start.toolName());
        case AgentEvent.ToolExecutionEnd end ->
                System.out.println("[已完成] " + end.toolName());
        case AgentEvent.RunSuspended s ->
                System.out.println("[等待审批] batchId=" + s.batchId());
        case AgentEvent.RunCompleted c ->
                System.out.println("\n[结束] tokens=" + c.result().totalUsage().totalTokens());
        case AgentEvent.RunFailed f ->
                System.err.println("\n[失败] " + f.error().getMessage());
        default -> {
        }
    }
})) {
    run.result().toCompletableFuture().join();
}
```

::: warning 区分「关闭订阅」和「取消运行」
HTTP / SSE 客户端断开时，只需要关闭订阅句柄 `sub.close()`，后台 `AgentRun` 会继续执行并保留事件历史，方便客户端重连续传。只有用户明确点了「停止生成」，才应该调用 `run.abort("user cancelled")`。
:::

[快速开始](/guide/quickstart) · [Spring Boot 模型配置](/guide/spring-boot) · [Solon 模型配置](/guide/solon)
