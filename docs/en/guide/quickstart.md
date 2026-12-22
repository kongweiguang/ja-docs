<!-- @author kongweiguang -->

# Quickstart

Ja 0.3.0 requires JDK 21. This example uses the built-in Mock provider: no API key or network access is needed.

## Add the dependency

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-core</artifactId>
  <version>0.3.0</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-core:0.3.0")
}
```

:::

## Run Mock

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;

try (AgentRuntime runtime = Ja.agent().model(ModelRef.mock("quickstart")).build()) {
    AgentRun run = runtime.openSession().prompt("Hello from Ja");
    System.out.println(run.result().toCompletableFuture().join().finalMessage().text());
}
```

## Use a real provider

`ModelRef` stores a protocol endpoint and a credential id, never the API key itself:

```java
ModelRef.openAi("gpt-4.1-mini");
ModelRef.openAiResponses("gpt-4.1-mini");
ModelRef.anthropic("claude-sonnet-4-5");
ModelRef.openAiCompatible(
        "deepseek", "deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY");
```

The compatible factory appends `/chat/completions` to its base URL. Resolve credential ids through environment-backed configuration or a secret manager. Keep secrets out of source, `ModelRef`, events, and logs.

## Events and concurrent users

`AgentRun.events()` returns `EventStream<AgentEvent, AgentResult>`. It replays retained history before live events; `onEvent` returns an `AutoCloseable` subscription. The stream also exposes a terminal result and cooperative cancellation.

Use one `SessionKey(tenantId, userId, sessionId)` per authorized conversation. Runs serialize within a session, while independent sessions can proceed concurrently:

```java
SessionKey key = new SessionKey("tenant-a", "user-42", "session-1");
AgentSession session = runtime.openSession(key);
AgentRun run = session.prompt("Review the latest deployment.");
```

[Spring Boot integration](/en/guide/spring-boot) · [Solon integration](/en/guide/solon) · [Model and stream APIs](/en/core/runtime-and-loop)
