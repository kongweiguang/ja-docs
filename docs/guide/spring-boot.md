<!-- @author kongweiguang -->

# Spring Boot 集成

`ja-agent-spring-boot-starter:0.3.0` 为 Spring Boot `3.5.14` 提供零样板自动装配：启动时创建共享的 `AgentRuntime`、自动扫描 `@JaTool` Bean、按需接入 Micrometer 可观测性，并在引入 Spring Web MVC 时提供可重连的 `AgentSseBridge`。

所有默认 Bean 都带 `@ConditionalOnMissingBean`，你在应用里自己定义一个同类型 Bean 就能直接替换。

## 1. 添加依赖

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-spring-boot-starter</artifactId>
  <version>0.3.0</version>
</dependency>

<!-- 需要对外暴露 SSE 接口时引入 -->
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-spring-boot-starter:0.3.0")
    // 需要 SSE 接口时引入
    implementation("org.springframework.boot:spring-boot-starter-web")
}
```

:::

确认 `maven-compiler-plugin` 开启了 `<parameters>true</parameters>`（Spring Boot parent 默认已开启），这样 `@JaTool` 的参数名才能正确生成 JSON Schema。

## 2. 写一个 `@JaTool` Bean

只要把类交给 Spring 管理并给公开方法加上 `@JaTool`，Starter 会在启动时自动扫描注册（包括 JDK/CGLIB 代理 Bean）：

```java
import io.github.kongweiguang.ja.agent.domain.tool.JaParam;
import io.github.kongweiguang.ja.agent.domain.tool.JaTool;
import io.github.kongweiguang.ja.agent.domain.tool.ToolCallContext;
import java.time.Instant;
import org.springframework.stereotype.Component;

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

## 3. 配置 `application.yml`

下面列出 `JaAgentProperties` 支持的全部 `ja.agent.*` 配置及默认值说明：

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
      api: openai-completions          # openai-completions / openai-responses / anthropic-messages / mock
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

::: warning 密钥配置
`model.api-key` 仅保留给本地开发临时调试，不要写进线上配置或日志。生产环境使用 `credential-id`，并注册自己的 `CredentialResolver` Bean 从 Secret Manager 读取密钥。
:::

## 4. 暴露可重连 SSE 接口

注入 `AgentRuntime` 和 `AgentSseBridge`，即可把后台运行的事件流推送给前端。断线重连时透传浏览器或客户端保存的 `Last-Event-ID` 和 `X-Ja-Stream-Epoch` 请求头：

```java
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.agent.domain.session.SessionKey;
import io.github.kongweiguang.ja.ai.domain.model.UserMessage;
import io.github.kongweiguang.ja.spring.web.AgentSseBridge;
import java.time.Duration;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
public class ChatController {
    private final AgentRuntime runtime;
    private final AgentSseBridge sseBridge;

    public ChatController(AgentRuntime runtime, AgentSseBridge sseBridge) {
        this.runtime = runtime;
        this.sseBridge = sseBridge;
    }

    @PostMapping(path = "/chat", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter chat(
            @RequestBody String prompt,
            @RequestHeader(name = "Last-Event-ID", required = false) String lastEventId,
            @RequestHeader(name = "X-Ja-Stream-Epoch", required = false) String streamEpoch) {
        // 生产环境应从鉴权上下文取得 tenantId/userId，并校验 sessionId 归属
        SessionKey key = new SessionKey("tenant-demo", "user-1", "default");
        AgentRun run = runtime.openSession(key).prompt(UserMessage.text(prompt), null);
        return sseBridge.bridge(run, lastEventId, streamEpoch, Duration.ofMinutes(5));
    }
}
```

客户端断连或超时只会释放这个 `SseEmitter`，**不会中止后台 `AgentRun`**。`AgentSseBridge` 会自动发送心跳注释、处理 epoch 变化重置（`streamReset`）、提示历史淘汰缺口（`stream_gap`），并对敏感字段做递归脱敏。

## 5. 按需挂载可选组件

在 Spring 配置类里直接注册对应 Bean，Starter 会自动把它们装配进 `AgentRuntime`：

```java
@Configuration
public class JaExtensionsConfig {
    @Bean
    SessionStore sessionStore(DataSource dataSource) {
        JdbcSessionSchema.install(dataSource);
        return new JdbcSessionStore(dataSource);
    }

    @Bean
    AgentExtension skillsExtension() {
        return new SkillsExtension(new FileSystemSkillSource(Path.of("skills")));
    }

    @Bean
    AgentRuntimeCustomizer customizer() {
        return builder -> builder.maxTurns(24);
    }
}
```

只要容器中同时存在 `AgentTool`、`AgentMiddleware`、`ToolGuardrail`、`AgentExtension`、`PromptSection`、`OutputContract<?>` 或 `Clock` Bean，都会自动参与装配；`AgentRuntimeCustomizer` 最后执行，适合集中调整策略。

[Solon 集成](/guide/solon) · [HITL 审批](/core/hitl-approval) · [上生产指南](/reference/production-guide)
