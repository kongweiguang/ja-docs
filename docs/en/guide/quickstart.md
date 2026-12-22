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

## 4. Complete minimal streaming Agent

Here is a self-contained `StreamingAgent.java` you can copy and run directly—covering `AgentRuntime` setup, live streaming subscriptions, tool progress events, and a terminal summary:

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.event.AgentEvent;
import io.github.kongweiguang.ja.agent.domain.run.AgentResult;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;
import io.github.kongweiguang.ja.ai.domain.stream.AssistantMessageEvent;

public class StreamingAgent {
    public static void main(String[] args) throws Exception {
        // Export first: export DEEPSEEK_API_KEY=your_api_key
        // For a zero-credential smoke run, swap to ModelRef.mock("quickstart") (empty output unless scripted with MockModelProvider#enqueueText)
        ModelRef model = ModelRef.openAiCompatible(
                "deepseek",
                "deepseek-chat",
                "https://api.deepseek.com/v1",
                "DEEPSEEK_API_KEY");

        try (AgentRuntime runtime = Ja.agent()
                .model(model)
                .systemPrompt("You are a concise backend assistant.")
                .build()) {
            AgentRun run = runtime.openSession()
                    .prompt("Summarize in 3 sentences where Java 21 virtual threads shine.");

            try (AutoCloseable sub = run.events().onEvent(sequenced -> {
                switch (sequenced.event()) {
                    case AgentEvent.MessageDelta delta -> {
                        if (delta.delta() instanceof AssistantMessageEvent.TextDelta text) {
                            System.out.print(text.delta());
                            System.out.flush();
                        } else if (delta.delta() instanceof AssistantMessageEvent.ThinkingDelta thinking) {
                            System.out.print(thinking.delta());
                            System.out.flush();
                        }
                    }
                    case AgentEvent.ToolExecutionStart start ->
                            System.out.println("\n[tool] " + start.toolName());
                    case AgentEvent.ToolExecutionEnd end ->
                            System.out.println("[tool done] " + end.toolName() + " error=" + end.result().isError());
                    case AgentEvent.RunFailed failed ->
                            System.err.println("\n[failed] " + failed.error().getMessage());
                    default -> {
                    }
                }
            })) {
                AgentResult result = run.result().toCompletableFuture().join();
                System.out.printf("%n%n[done] state=%s turns=%d totalTokens=%d%n",
                        result.state(), result.turns(), result.totalUsage().totalTokens());
            }
        }
    }
}
```

Sample output:

```text
Java 21 virtual threads shine in high-concurrency, I/O-bound backend services such as HTTP, RPC, and database calls.
They let you keep straightforward synchronous code while scaling to large numbers of concurrent connections.
For CPU-bound workloads, prefer a bounded thread pool or parallel streams.

[done] state=COMPLETED turns=1 totalTokens=128
```

Adding `.toolsFromObject(new TimeTools())` on `Ja.agent()` automatically streams tool start and completion events through the same subscriber. Closing `sub` only unsubscribes that viewer; it never aborts the background run.

## 5. Multi-user concurrency

Create **one shared `AgentRuntime`** per application and open sessions per authorized `SessionKey(tenantId, userId, sessionId)`. Calls within the same session serialize automatically, while independent sessions run concurrently on JDK 21 virtual threads.

[Spring Boot](/en/guide/spring-boot) · [Solon](/en/guide/solon) · [AI Coding Skill](/en/guide/ai-skill)
