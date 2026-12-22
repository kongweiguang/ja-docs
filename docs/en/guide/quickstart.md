<!-- @author kongweiguang -->

# Quickstart

Follow five small steps to go from a zero-credential mock run to persistent multi-turn chat, custom tools, live event streaming, and multi-user concurrency.

## Requirements and install

Ja `0.3.1` requires **JDK 21+** (no `--enable-preview`) and **Maven 3.9+** or Gradle 8+.

| Project type | Recommended artifact |
| --- | --- |
| Standalone pure Java | `ja-agent-core` (pulls `ja-ai`) |
| Spring Boot 3.5 service | `ja-agent-spring-boot-starter` |
| Solon 4.1 service | `ja-agent-solon-starter` (plus optional `solon-web-sse`) |

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-core</artifactId>
  <version>0.3.1</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-core:0.3.1")
}
```

:::

::: tip Enable `-parameters`
When using `@JaTool`, set `<parameters>true</parameters>` in `maven-compiler-plugin` so Ja derives JSON Schema property names from compiled Java parameter names.
:::

## 1. Zero-credential Mock run

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.run.AgentResult;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;

public class HelloJa {
    public static void main(String[] args) {
        try (AgentRuntime runtime = Ja.agent()
                .model(ModelRef.mock("quickstart"))
                .build()) {
            AgentResult result = runtime.openSession()
                    .prompt("Hello from Ja")
                    .result().toCompletableFuture().join();
            System.out.println(result.finalMessage().text());
        }
    }
}
```

## 2. Real model + persistent multi-turn sessions

```java
ModelRef model = ModelRef.openAiCompatible(
        "deepseek", "deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY");
SessionKey key = new SessionKey("tenant-demo", "alice", "note-session-1");

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .sessionStore(new JsonlSessionStore(Path.of(".ja-sessions")))
        .build()) {
    var session = runtime.openSession(key);
    session.prompt("My name is Alice and I am preparing a Java 21 talk.")
            .result().toCompletableFuture().join();
    var reply = session.prompt("What is my name and topic?")
            .result().toCompletableFuture().join();
    System.out.println(reply.finalMessage().text());
}
```

Other built-in factories: `ModelRef.openAi("gpt-4.1-mini")`, `ModelRef.openAiResponses("gpt-4.1-mini")`, and `ModelRef.anthropic("claude-sonnet-4-5")`. `ModelRef` holds a credential ID, never a raw API key.

## 3. Add a `@JaTool`

```java
public static class TimeTools {
    @JaTool(name = "current_time", description = "Get current time in a timezone", readOnly = true)
    public String currentTime(
            @JaParam(description = "IANA timezone, e.g. Asia/Shanghai") String timezone) {
        return ZonedDateTime.now(ZoneId.of(timezone)).toString();
    }
}
```

Register it with `.toolsFromObject(new TimeTools())` (or annotate with `@Component` when using the Spring Boot or Solon starter).

## 4. Stream events live

```java
AgentRun run = session.prompt("Check the time in Shanghai and give three tips.");
try (AutoCloseable sub = run.events().onEvent(sequenced -> {
    switch (sequenced.event()) {
        case AgentEvent.MessageDelta delta -> {
            if (delta.delta() instanceof AssistantMessageEvent.TextDelta t) {
                System.out.print(t.delta());
            }
        }
        case AgentEvent.ToolExecutionStart start ->
                System.out.println("\n[tool] " + start.toolName());
        default -> {
        }
    }
})) {
    run.result().toCompletableFuture().join();
}
```

Closing `sub` only unsubscribes that viewer; it never aborts the background run.

## 5. Multi-user concurrency

Create **one shared `AgentRuntime`** per application and open sessions per authorized `SessionKey(tenantId, userId, sessionId)`. Calls within the same session serialize automatically, while independent sessions run concurrently on JDK 21 virtual threads.

[Spring Boot](/en/guide/spring-boot) · [Solon](/en/guide/solon) · [AI Coding Skill](/en/guide/ai-skill)
