<!-- @author kongweiguang -->

# Solon Integration

`ja-agent-solon-starter` provides native **Solon `4.1.1`** SPI plugin auto-configuration (`JaAgentSolonPlugin`), explicit `Props` binding (supporting both camelCase and kebab-case keys), `@JaTool` component scanning, host SPI bean collection, optional Micrometer observability, and an optional `solon-web-sse` `AgentSseBridge`.

## Dependency

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-solon-starter</artifactId>
  <version>1.0.0</version>
</dependency>
<!-- Optional: only needed when exposing Solon SSE endpoints -->
<dependency>
  <groupId>org.noear</groupId>
  <artifactId>solon-web-sse</artifactId>
  <version>4.1.1</version>
</dependency>
```

## Controller Example

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.solon.web.AgentSseBridge;
import java.time.Duration;
import org.noear.solon.annotation.*;
import org.noear.solon.web.sse.SseEmitter;

@Controller
public class ChatController {
    @Inject
    private AgentRuntime runtime;

    @Inject
    private AgentSseBridge sseBridge;

    @Post
    @Mapping("/api/chat")
    public SseEmitter chat(String prompt, @Header("Last-Event-ID") String lastEventId) {
        AgentRun<String> run = runtime.openSession().prompt(prompt);
        return sseBridge.bridge(run, lastEventId, Duration.ofMinutes(5));
    }
}
```

### Notable Defaults vs Spring Boot Starter
- `ja.agent.compaction.output-reserve-tokens` defaults to `4096` (vs `8192` in Spring Boot).
- `ja.agent.observability.allowed-providers` defaults to `openai, anthropic, google, mock`.
- `ja.agent.prompt-cache.cache-*` flags default to `null` and inherit from `ja.agent.prompt-cache.mode`.
- Resources owned by the plugin (`AgentSseBridge`, `AgentRuntime`, `OkHttpTransport`) close idempotently in LIFO order on Solon shutdown.
