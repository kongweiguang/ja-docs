<!-- @author kongweiguang -->

# Solon 集成

`ja-agent-solon-starter:0.3.1` 通过 Solon SPI（`META-INF/solon/ja-agent-solon-starter.properties`）自动生效，无需额外注解即可创建共享的 `AgentRuntime`、扫描 `@JaTool` Bean、按需接入 Micrometer 可观测性，并在引入 `solon-web-sse` 时提供可重连的 `AgentSseBridge`。

如果应用自己注册了同类型 Bean（例如 `SessionStore`、`HttpTransport`、`AgentRuntime`、`AgentSseBridge`），Starter 会自动避让，且停机时只关闭由 Starter 自己创建的资源。

## 1. 添加依赖

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-solon-starter</artifactId>
  <version>0.3.1</version>
</dependency>

<!-- 可选：需要暴露 Solon SSE 接口时引入 -->
<dependency>
  <groupId>org.noear</groupId>
  <artifactId>solon-web-sse</artifactId>
  <version>4.1.1</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-solon-starter:0.3.1")
    // 可选：SSE 支持
    // implementation("org.noear:solon-web-sse:4.1.1")
}
```

:::

::: tip 编译参数
请在 `maven-compiler-plugin` 中开启 `<parameters>true</parameters>`，以便 `@JaTool` 根据 Java 参数名生成 JSON Schema。
:::

## 2. 写一个 `@JaTool` 组件

Starter 通过 Solon `BeanExtractor` 与容器扫描自动发现 `@Component` / `@Bean` 中的公开 `@JaTool` 方法；遇到单例代理时，会自动通过 `BeanWrap#get(true)` 回退读取原始目标类上的注解：

```java
import io.github.kongweiguang.ja.agent.domain.tool.JaParam;
import io.github.kongweiguang.ja.agent.domain.tool.JaTool;
import io.github.kongweiguang.ja.agent.domain.tool.ToolCallContext;
import java.time.Instant;
import org.noear.solon.annotation.Component;

@Component
public class TimeTools {
    @JaTool(name = "current_time", description = "获取当前 UTC 时间", readOnly = true)
    public String currentTime() {
        return Instant.now().toString();
    }

    @JaTool(name = "whoami", description = "查询当前对话所属租户与用户", readOnly = true)
    public String whoami(
            @JaParam(description = "可选备注", required = false) String note,
            ToolCallContext context) {
        return context.sessionKey().tenantId() + "/" + context.sessionKey().userId();
    }
}
```

## 3. 配置 `app.yml`

Starter 直接从 Solon `Props` 显式绑定配置，同时支持 kebab-case 与 camelCase 键名（以及 `ms` / `s` / `m` / `h` / `d` 和 ISO-8601 `Duration`），即使只依赖精简版 `org.noear:solon` 也能正常生效：

```yaml
ja:
  agent:
    enabled: true
    system-prompt: "你是一个严谨的后端助手。"
    max-turns: 16
    shutdown-timeout: 5s
    tool-execution-mode: PARALLEL      # PARALLEL / SEQUENTIAL
    steering-mode: ONE_AT_A_TIME       # ONE_AT_A_TIME / ALL
    follow-up-mode: ONE_AT_A_TIME      # ONE_AT_A_TIME / ALL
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
      type: MEMORY                     # MEMORY / JSONL（或自己注册 SessionStore Bean 覆盖）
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

`model.api-key` 仅用于本地开发临时调试，生产环境请通过 `credential-id` 与自定义 `CredentialResolver` 读取外部密钥。

## 4. 暴露可重连 SSE 接口

引入 `org.noear:solon-web-sse` 后，直接注入 `AgentRuntime` 和 `AgentSseBridge`：

```java
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.agent.domain.session.SessionKey;
import io.github.kongweiguang.ja.solon.web.AgentSseBridge;
import java.time.Duration;
import org.noear.solon.annotation.Controller;
import org.noear.solon.annotation.Header;
import org.noear.solon.annotation.Inject;
import org.noear.solon.annotation.Mapping;
import org.noear.solon.annotation.Post;
import org.noear.solon.web.sse.SseEmitter;

@Controller
public class ChatController {
    @Inject
    private AgentRuntime runtime;

    @Inject
    private AgentSseBridge sseBridge;

    @Post
    @Mapping("/chat")
    public SseEmitter chat(
            String prompt,
            @Header("Last-Event-ID") String lastEventId,
            @Header("X-Ja-Stream-Epoch") String streamEpoch) {
        // 生产环境应从鉴权上下文取得 tenantId/userId，并校验 sessionId 归属
        SessionKey key = new SessionKey("tenant-demo", "user-1", "default");
        AgentRun run = runtime.openSession(key).prompt(prompt);
        return sseBridge.bridge(run, lastEventId, streamEpoch, Duration.ofMinutes(5));
    }
}
```

SSE 连接断开或超时只释放当前 `SseEmitter` 订阅，**不会中止后台 `AgentRun`**；支持 `<epoch>:<sequence>` 断线重连、`stream_gap` 缺口通知、心跳注释、慢消费者隔离和敏感字段递归脱敏。

## 5. 自定义扩展与覆盖

在 `@Configuration` 中注册任意 `SessionStore`、`AgentTool`、`AgentMiddleware`、`ToolGuardrail`、`AgentExtension`、`PromptSection`、`OutputContract<?>`、`Clock` 或 `AgentRuntimeCustomizer` Bean，Starter 会在 `Constants.LF_IDX_PLUGIN_BEAN_BUILD` 阶段自动组合进 `AgentRuntime`：

```java
@Configuration
public class JaExtensionsConfig {
    @Bean
    public SessionStore sessionStore(DataSource dataSource) {
        JdbcSessionSchema.install(dataSource);
        return new JdbcSessionStore(dataSource);
    }

    @Bean
    public AgentRuntimeCustomizer customizer() {
        return builder -> builder.maxTurns(24);
    }
}
```

[Spring Boot 集成](/guide/spring-boot) · [HITL 审批](/core/hitl-approval) · [上生产指南](/reference/production-guide)
