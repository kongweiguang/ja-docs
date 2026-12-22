<!-- @author kongweiguang -->

# Solon 集成

`ja-agent-solon-starter:0.3.0` 通过 Solon SPI（`META-INF/solon/ja-agent-solon-starter.properties`）自动装配 `AgentRuntime`、模型 provider registry、默认 `SessionStore`、可选 Micrometer 可观测性中间件，以及可选 `solon-web-sse` 可重连 SSE 桥接器。应用可通过注册同类型 Bean 覆盖默认组件。

## 依赖与工具扫描

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-solon-starter</artifactId>
  <version>0.3.0</version>
</dependency>

<!-- 可选：需要 Solon SSE 端点时引入 -->
<dependency>
  <groupId>org.noear</groupId>
  <artifactId>solon-web-sse</artifactId>
  <version>4.1.1</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-solon-starter:0.3.0")
    // 可选：SSE 支持
    // implementation("org.noear:solon-web-sse:4.1.1")
}
```

:::

Starter 通过 `BeanExtractor` 与容器扫描发现 `@Component` / `@Bean` 对象中的公开 `@JaTool` 方法（含代理对象回退），Schema 从 Java 参数类型生成，方法执行仍经过运行时的参数校验和工具守卫。

```java
@Component
public class TimeTools {
    @JaTool(name = "current_time", description = "Get the current UTC time", readOnly = true)
    public String currentTime() {
        return Instant.now().toString();
    }
}
```

## `ja.agent.*` 属性

Starter 直接从 Solon `Props` 显式绑定配置，同时支持 kebab-case 与 camelCase 键名，无需额外依赖 YAML/JSON 对象映射模块即可生效。

```yaml
ja:
  agent:
    enabled: true
    system-prompt: "You are a careful backend assistant."
    max-turns: 16
    shutdown-timeout: 5s
    tool-execution-mode: PARALLEL
    steering-mode: ONE_AT_A_TIME
    follow-up-mode: ONE_AT_A_TIME
    model:
      provider: deepseek
      name: deepseek-chat
      api: openai-completions
      endpoint: https://api.deepseek.com/v1/chat/completions
      credential-id: DEEPSEEK_API_KEY
      thinking-level: OFF
      # temperature: 0.2
      # max-tokens: 4096
    store:
      type: MEMORY
      # type: JSONL
      # directory: /var/lib/my-service/ja-sessions
    compaction:
      context-window-tokens: 128000
      output-reserve-tokens: 8192
      auto-compact-threshold: 0.8
      keep-recent-turns: 4
    retry:
      max-attempts: 3
      initial-delay: 300ms
      max-delay: 10s
    approval:
      timeout: 24h
      policy-revision: v1
    subrun:
      max-depth: 2
      max-concurrent-children: 4
      inherit-attachments: false
      enable-subtask-tool: false
      allowed-tools: []
    attachments:
      max-file-bytes: 10485760
      max-request-bytes: 26214400
      max-attachments-per-message: 8
      max-attachments-per-request: 16
    observability:
      enabled: true
      metrics-enabled: true
      tracing-enabled: false
      histogram-enabled: false
      allowed-providers: [openai, anthropic, mock]
      allowed-models: []
      allowed-tool-names: []
```

`model.api-key` 仅用于本地开发，不要在线上配置；生产环境优先保留 `credential-id`，由自定义 `CredentialResolver` 读取外部密钥。

## 自定义扩展与覆盖

Starter 在 `Constants.LF_IDX_PLUGIN_BEAN_BUILD` 阶段装配默认组件，不会覆盖用户已注册的 Bean（`SessionStore`、`HttpTransport`、`CredentialResolver`、`RetryPolicy`、`ProviderRegistry`、`AgentRuntime`、`AgentSseBridge`、`ObservabilityMiddleware`）。此外，容器中的 `AgentTool`、`AgentMiddleware`、`ToolGuardrail`、`AgentExtension`、`PromptSection`、`OutputContract<?>`、`Clock` 与 `AgentRuntimeCustomizer` 会自动参与组合；应用停机时仅关闭由 Starter 创建的资源。

## 可重连 SSE

引入 `org.noear:solon-web-sse` 后，Starter 自动装配共享的 `AgentSseBridge`：

```java
@Controller
public class ChatController {
    @Inject
    private AgentRuntime runtime;

    @Inject
    private AgentSseBridge sseBridge;

    @Post
    @Mapping("/chat")
    public SseEmitter chat(String prompt, @Header("Last-Event-ID") String lastEventId) {
        AgentRun run = runtime.openSession().prompt(prompt);
        return sseBridge.bridge(run, lastEventId, Duration.ofMinutes(5));
    }
}
```

SSE 连接断开或超时只释放当前 `SseEmitter` 订阅，不会中止后台运行中的 `AgentRun`；支持 `<epoch>:<sequence>` 断线重连、`stream_gap` 缺口通知、心跳注释帧、慢消费者隔离以及敏感字段递归脱敏。

::: warning 会话归属
不能仅凭客户端提交的 session id 查找会话。先在服务端验证租户和用户授权，再从受控的会话映射取得 `SessionKey` 与运行句柄。
:::

[Spring Boot 集成](/guide/spring-boot) · [工具权限与审批](/core/hitl-approval) · [上生产指南](/reference/production-guide)
