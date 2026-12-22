<!-- @author kongweiguang -->

# Spring Boot integration

`ja-agent-spring-boot-starter:0.3.0` auto-configures an `AgentRuntime`, provider registry, default session store, and optional observability middleware. Default beans can be replaced by application beans where the auto-configuration uses `@ConditionalOnMissingBean`.

## Dependency and tools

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

The starter scans Spring beans for public methods annotated with `@JaTool`. Java argument types are used to create the tool schema; runtime validation and guardrails still run before a method is invoked.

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

These names are bound by `JaAgentProperties` under `ja.agent`. The default model route is OpenAI Completions. In production, use a credential id resolved by an application `CredentialResolver`.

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

`model.api-key` is a local-development convenience and must not be configured as a production secret. Use `credential-id` with a resolver backed by the deployment's secret store.

## Reconnectable SSE

`AgentSseBridge.bridge(run, afterSequence, timeout)` streams a run and replays events after the client's last received sequence. A disconnected SSE emitter does not abort the background run. Resolve the existing run only after checking tenant and user ownership; the sequence is a replay cursor, not an authorization token. Bridge output recursively redacts sensitive fields.

[HITL approval](/en/core/hitl-approval) · [Production guide](/en/reference/production-guide)
