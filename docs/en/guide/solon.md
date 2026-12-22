<!-- @author kongweiguang -->

# Solon integration

`ja-agent-solon-starter:0.3.0` discovers `JaAgentSolonPlugin` via Solon SPI (`META-INF/solon/ja-agent-solon-starter.properties`) and auto-configures an `AgentRuntime`, provider registry, default `SessionStore`, optional Micrometer observability middleware, and an optional `solon-web-sse` reconnectable `AgentSseBridge`. Any matching bean registered by your application takes precedence over the starter default.

## Dependency and tool scanning

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-solon-starter</artifactId>
  <version>0.3.0</version>
</dependency>

<!-- Optional: add when exposing Solon SSE endpoints -->
<dependency>
  <groupId>org.noear</groupId>
  <artifactId>solon-web-sse</artifactId>
  <version>4.1.1</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-solon-starter:0.3.0")
    // Optional SSE support:
    // implementation("org.noear:solon-web-sse:4.1.1")
}
```

:::

The starter scans Solon beans for public methods annotated with `@JaTool` (including singleton proxy fallback to the target class). Schemas are derived from Java parameter types, and invocations still run through runtime validation and guardrails.

```java
@Component
public class TimeTools {
    @JaTool(name = "current_time", description = "Get the current UTC time", readOnly = true)
    public String currentTime() {
        return Instant.now().toString();
    }
}
```

## Configuration properties

`JaAgentProperties` binds explicitly from Solon `Props` under `ja.agent`, supporting both kebab-case and camelCase keys without requiring optional YAML/JSON binder dependencies.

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
    store:
      type: MEMORY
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
```

`model.api-key` is strictly a local-development convenience. In production, use `credential-id` with a `CredentialResolver` backed by your secret store.

## Reconnectable SSE

When `org.noear:solon-web-sse` is on the classpath, the starter registers a shared `AgentSseBridge` backed by `org.noear.solon.web.sse.SseEmitter`:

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

Disconnecting or timing out an emitter releases only that subscription and never aborts the background run. The bridge supports epoch-aware `<epoch>:<sequence>` cursors, `stream_gap` notices, heartbeat comments, slow-consumer isolation, and recursive secret redaction. Only starter-owned resources are closed on shutdown.

[Spring Boot integration](/en/guide/spring-boot) · [HITL approval](/en/core/hitl-approval) · [Production guide](/en/reference/production-guide)
