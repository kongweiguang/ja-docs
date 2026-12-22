<!-- @author kongweiguang -->

# 模型路由与流式协议

## `ModelRef` 是路由，不是凭据

`io.github.kongweiguang.ja.ai.domain.model.ModelRef` 保存 `provider`、`model`、`api`、完整 endpoint、`credentialId`、兼容选项与模型能力。它不接收明文密钥。

| 工厂 | 协议 | credential id |
| --- | --- | --- |
| `ModelRef.openAi(model)` | `openai-completions` | `OPENAI_API_KEY` |
| `ModelRef.openAiResponses(model)` | `openai-responses` | `OPENAI_API_KEY` |
| `ModelRef.anthropic(model)` | `anthropic-messages` | `ANTHROPIC_API_KEY` |
| `ModelRef.openAiCompatible(provider, model, baseUrl, credentialId)` | OpenAI Completions 兼容协议 | 调用方提供 |
| `ModelRef.mock(model)` | 本地 `mock` 协议 | 无 |

兼容工厂会在 base URL 后补 `/chat/completions`，传完整 route 时不会重复追加。不同 API 形态使用不同 provider adapter；不要只因供应商名称相同就假设它实现了同一协议。

`CredentialResolver` 是 `io.github.kongweiguang.ja.ai.domain.spi` 下的函数式接口：`Optional<String> resolve(String credentialId)`。建议按租户和部署环境在 resolver 内接 Secret Manager，并确保解析出的 secret 不进入日志、模型事件或异常消息。

## 协议适配

Ja 0.3.0 内置：

- OpenAI Chat Completions (`openai-completions`)
- OpenAI Responses (`openai-responses`)
- Anthropic Messages (`anthropic-messages`)
- 零凭据 Mock (`mock`)

OpenAI-compatible 网关（例如 DeepSeek）使用 Completions 适配器，并通过 `ModelRef` 指明 endpoint 与 credential id。每个协议映射都保留 Ja 的公共消息、工具调用和流式事件模型。

## `EventStream` 生命周期

`EventStream<E, R>` 提供 `subscribe` / `onEvent`、`historySince(afterSequence)`、`result()`、`cancel(reason)` 和 `close()`。订阅时会先重放保留历史，再接续实时事件。每个 subscriber queue 与 replay history 都有限；发布不等待单个订阅者，达到订阅者上限时通过慢消费者异常关闭该订阅。

取消沿调用链传到模型生产任务。`cancel` 可重复调用，第一次会触发生产取消并结束 observer；最终结果 stage 会以失败或取消状态结束。关闭单个订阅只释放该订阅资源，不自动取消 AgentRun。

::: warning 区分取消对象
HTTP/SSE 客户端断开时，通常只应关闭它的流订阅。只有业务请求明确取消运行时，才调用 run 的 abort/cancel 路径。
:::

## 路由检查清单

1. `api` 与 endpoint path 对应同一协议。
2. credential id 由可信 resolver 解析，且该租户只能取到自己的凭据。
3. endpoint 需要的模型能力（工具、结构化输出、多模态）在 `ModelCapabilities` 中如实声明。
4. 兼容网关的错误码和流式终止帧经过真实环境验证。

[快速开始](/guide/quickstart) · [Spring Boot 模型配置](/guide/spring-boot)
