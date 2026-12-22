<!-- @author kongweiguang -->

# Quickstart

## Prerequisites

- **JDK 21+** (no `--enable-preview` needed)
- **Enable `-parameters`** in your Java compiler so `@JaTool` preserves parameter names for JSON Schema generation.

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>io.github.kongweiguang</groupId>
      <artifactId>ja-bom</artifactId>
      <version>1.0.0</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>

<dependencies>
  <dependency>
    <groupId>io.github.kongweiguang</groupId>
    <artifactId>ja-agent-core</artifactId>
  </dependency>
</dependencies>
```

## 1. 5-Line Mock Quickstart (Zero Credentials)

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.ai.model.ModelRef;

try (AgentRuntime runtime = Ja.agent().model(ModelRef.mock("quickstart")).build()) {
    AgentRun<String> run = runtime.openSession().prompt("Hello from Ja");
    AgentResult<String> result = run.result().toCompletableFuture().join();
    if (result.isSuccess() && result.finalMessage() != null) {
        System.out.println(result.finalMessage().text());
    }
}
```

## 2. Streaming Agent with `@JaTool`, Persistence & Idempotency

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.event.AgentEvent;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.run.RunRequest;
import io.github.kongweiguang.ja.agent.session.SessionKey;
import io.github.kongweiguang.ja.agent.store.local.JsonlAgentStore;
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import io.github.kongweiguang.ja.ai.model.ModelRef;
import io.github.kongweiguang.ja.ai.stream.AssistantMessageEvent;
import java.nio.file.Path;

public class OrderTools {
    @JaTool(name = "query_order", description = "Look up order status by ID", readOnly = true)
    public String queryOrder(
            @JaParam(description = "Order ID, e.g. ORD-1024") String orderId,
            ToolCallContext ctx) {
        return "tenant=" + ctx.sessionKey().tenantId() + ", order=" + orderId + ", status=PAID";
    }
}

ModelRef model = ModelRef.openAiCompatible(
        "deepseek", "deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY");
// Also supported: ModelRef.openAi(...), ModelRef.openAiResponses(...),
// ModelRef.anthropic(...), ModelRef.gemini(...)

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .systemPrompt("You are a careful backend assistant.")
        .toolsFromObject(new OrderTools())
        .store(new JsonlAgentStore(Path.of(".ja-sessions")))
        .build()) {
    var session = runtime.openSession(new SessionKey("tenant-acme", "user-42", "session-001"));
    AgentRun<String> run = session.start(RunRequest.<String>builder()
            .text("Check the status of order ORD-1024.")
            .operationKey("req-2026-001")
            .build());

    try (AutoCloseable sub = run.events().onEvent(sequenced -> {
        switch (sequenced.event()) {
            case AgentEvent.MessageDelta d when d.delta() instanceof AssistantMessageEvent.TextDelta t ->
                    System.out.print(t.delta());
            case AgentEvent.ToolExecutionStart s ->
                    System.out.println("\n[tool] " + s.toolName());
            default -> {}
        }
    })) {
        run.result().toCompletableFuture().join();
    }
}
```
