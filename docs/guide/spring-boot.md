<!-- @author kongweiguang -->

# Spring Boot 集成

`ja-agent-spring-boot-starter:0.3.0` 会自动创建 `AgentRuntime`、模型 provider registry、默认 SessionStore 和可选可观测性 middleware。应用可用自己的 bean 替换受 `@ConditionalOnMissingBean` 保护的默认组件。

## 依赖与工具扫描

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-spring-boot-starter</artifactId>
  <version>0.3.0</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-spring-boot-starter:0.3.0")
}
```

:::

Starter 扫描 Spring bean 的公开方法；标注 `@JaTool` 的方法成为 Agent 工具。Schema 从 Java 参数类型生成，方法执行仍经过运行时的参数校验和工具守卫。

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

以下名称来自 `JaAgentProperties`。默认模型配置指向 OpenAI Completions；线上应将 credential id 解析到部署平台的密钥存储。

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

`model.api-key` 只为本地开发保留，是明文 secret convenience；不要在线上配置，也不要记录完整 properties 对象。生产环境优先保留 `credential-id`，由 `CredentialResolver` 读取外部密钥。

## 可重连 SSE

注入 `AgentSseBridge` 后，把运行句柄和客户端最后收到的序号交给 bridge：

```java
@PostMapping(path = "/chat", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
public SseEmitter chat(@RequestBody String prompt,
                       @RequestHeader(name = "Last-Event-ID", defaultValue = "0") long after) {
    AgentRun run = runtime.openSession().prompt(prompt);
    return sseBridge.bridge(run, after, Duration.ofMinutes(5));
}
```

真实应用需要用稳定的租户 / 用户 / 会话键找到既有 run，再传入客户端保存的 `afterSequence`。SSE 断线只释放 emitter，不会中止后台运行；客户端可按已消费序号重连。Bridge 对输出事件做递归敏感字段脱敏。

::: warning 会话归属
不能仅凭客户端提交的 session id 查找会话。先在服务端验证租户和用户授权，再从受控的会话映射取得 `SessionKey` 与运行句柄。
:::

[工具权限与审批](/core/hitl-approval) · [上生产指南](/reference/production-guide)
