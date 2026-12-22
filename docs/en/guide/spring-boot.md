<!-- @author kongweiguang -->

# Spring Boot Integration

`ja-agent-spring-boot-starter` integrates Ja `1.0.0` with **Spring Boot `3.5.14`** while keeping `ja-ai` and `ja-agent-core` free of Spring dependencies.

## Dependency & Configuration

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-spring-boot-starter</artifactId>
  <version>1.0.0</version>
</dependency>
```

```yaml
ja:
  agent:
    system-prompt: "You are a reliable backend assistant."
    max-turns: 16
    auto-recovery: true
    model:
      provider: deepseek
      name: deepseek-chat
      api: openai-completions
      endpoint: https://api.deepseek.com/v1/chat/completions
      credential-id: DEEPSEEK_API_KEY
    store:
      type: JSONL # MEMORY | JSONL (declare an AgentStore @Bean for JdbcAgentStore)
      directory: ./data/ja-sessions
    sse:
      buffer-size: 256
      heartbeat-interval: 15s
      max-timeout: 10m
```

## Auto-Collected SPI Beans & Reconnectable SSE

Declare Spring beans of type `AgentStore`, `AgentExtension`, `AgentMiddleware`, `ToolGuardrail`, `ContextContributor`, `PromptSection`, `RunProfile`, `OutputContract<?>`, `ModelProvider`, `ExecutionTraceBridge`, or `AgentRuntimeCustomizer` and the starter wires them automatically. `@Component` beans with `@JaTool` methods are discovered by `JaToolBeanScanner` (AOP proxy-aware).

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.spring.web.AgentSseBridge;
import java.time.Duration;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
public class ChatController {
    private final AgentRuntime runtime;
    private final AgentSseBridge sseBridge;

    public ChatController(AgentRuntime runtime, AgentSseBridge sseBridge) {
        this.runtime = runtime;
        this.sseBridge = sseBridge;
    }

    @PostMapping(path = "/api/chat", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter chat(
            @RequestBody String prompt,
            @RequestHeader(name = "Last-Event-ID", required = false) String lastEventId) {
        AgentRun<String> run = runtime.openSession().prompt(prompt);
        return sseBridge.bridge(run, lastEventId, Duration.ofMinutes(5));
    }
}
```

`Last-Event-ID` uses the 3-part cursor `journalCursor:streamEpoch:liveSequence`. Disconnecting or timing out an `SseEmitter` releases the subscription without cancelling the background `AgentRun`.
