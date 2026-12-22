<!-- @author kongweiguang -->

# Solon 集成

`ja-agent-solon-starter` 为 **Solon 4.1**（基线 `4.1.1`）提供原生 SPI 插件自动装配能力。它不依赖 Spring，也不强制引入 `solon-web-sse`，保持极小的运行体积与快速的冷启动。

## 1. 引入依赖

```xml
<dependencies>
  <!-- Ja Solon Starter（自动引入 ja-ai 与 ja-agent-core） -->
  <dependency>
    <groupId>io.github.kongweiguang</groupId>
    <artifactId>ja-agent-solon-starter</artifactId>
    <version>1.0.0</version>
  </dependency>

  <!-- 可选：仅当需要暴露 Solon SSE 端点时引入 -->
  <dependency>
    <groupId>org.noear</groupId>
    <artifactId>solon-web-sse</artifactId>
    <version>4.1.1</version>
  </dependency>
</dependencies>
```

## 2. 配置 `app.yml`

Solon Starter 通过 `JaAgentProperties.bind(Props)` 做显式属性绑定，同时兼容 **kebab-case**（如 `max-turns`）与 **camelCase**（如 `maxTurns`），支持时长简写（`ms` / `s` / `m` / `h` / `d` 以及 ISO-8601 `PT...`）和逗号分隔列表，无需额外对象映射模块：

```yaml
ja:
  agent:
    enabled: true
    system-prompt: "你是一个严谨的后端业务助手。"
    max-turns: 16
    model:
      provider: deepseek
      name: deepseek-chat
      api: openai-completions
      endpoint: https://api.deepseek.com/v1/chat/completions
      credential-id: DEEPSEEK_API_KEY
    store:
      type: JSONL
      directory: ./data/ja-sessions
    sse:
      buffer-size: 256
      heartbeat-interval: 15s
```

### 与 Spring Boot Starter 的细微差异对照

绝大部分配置项与 Spring Boot Starter 完全一致，以下是 Solon 版的 4 处细节差异：

| 差异点 | Spring Boot Starter | Solon Starter |
| --- | --- | --- |
| `ja.agent.compaction.output-reserve-tokens` 默认值 | `8192` | `4096` |
| `ja.agent.observability.allowed-providers` 默认值 | `openai, anthropic, mock` | `openai, anthropic, google, mock` |
| `ja.agent.prompt-cache.cache-*` 未配置时行为 | 原始 `boolean` 默认 `false` | 包装 `Boolean` 默认 `null`，自动继承 `mode` 预设 |
| `SseEmitter` 类型 | `org.springframework.web.servlet.mvc.method.annotation.SseEmitter` | `org.noear.solon.web.sse.SseEmitter` |

## 3. 注册 `@JaTool` 与暴露可重连 SSE 接口

### 声明工具组件

`JaAgentSolonPlugin` 通过 `META-INF/solon/ja-agent-solon-starter.properties` 自动被 Solon 发现并加载，注册 `JaTool` 提取器扫描所有 `@Component` / `@Bean` 上的 `@JaTool` 方法（支持代理感知与单例回退，绝不拆解非单例代理）：

```java
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import org.noear.solon.annotation.Component;

@Component
public class TimeAndOrderTools {

    @JaTool(name = "query_order", description = "查询订单状态", readOnly = true)
    public String queryOrder(
            @JaParam(description = "订单编号") String orderId,
            ToolCallContext ctx) {
        return "tenant=" + ctx.sessionKey().tenantId() + ", order=" + orderId + ", status=PAID";
    }
}
```

### 暴露可重连 SSE 控制器

当 classpath 存在 `org.noear.solon.web.sse.SseEmitter` 时，插件自动装配 `AgentSseBridge`（提供 `bridge(run, lastEventId, timeout)` 与 `bridge(runKey, lastEventId, timeout)` 三个重载，并额外暴露 `delivery()`、`heartbeatInterval()`、`streamEpoch()` 查询方法）：

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.run.RunKey;
import io.github.kongweiguang.ja.agent.session.SessionKey;
import io.github.kongweiguang.ja.agent.solon.web.AgentSseBridge;
import java.time.Duration;
import org.noear.solon.annotation.Controller;
import org.noear.solon.annotation.Get;
import org.noear.solon.annotation.Header;
import org.noear.solon.annotation.Inject;
import org.noear.solon.annotation.Mapping;
import org.noear.solon.annotation.Path;
import org.noear.solon.annotation.Post;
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
        SessionKey key = new SessionKey("tenant-acme", "user-42", "session-001");
        AgentRun<String> run = runtime.openSession(key).prompt(prompt);
        return sseBridge.bridge(run, lastEventId, Duration.ofMinutes(5));
    }

    @Get
    @Mapping("/api/sessions/{sessionId}/runs/{runId}/events")
    public SseEmitter reconnect(
            @Path("sessionId") String sessionId,
            @Path("runId") String runId,
            @Header("Last-Event-ID") String lastEventId) {
        RunKey runKey = new RunKey(new SessionKey("tenant-acme", "user-42", sessionId), runId);
        return sseBridge.bridge(runKey, lastEventId, Duration.ofMinutes(5));
    }
}
```

::: warning 不要混用 Spring 的 `SseEmitter`
在 Solon 应用中，请确认导入的是 **`org.noear.solon.web.sse.SseEmitter`** 与 **`io.github.kongweiguang.ja.agent.solon.web.AgentSseBridge`**。与 Spring Boot 版一致，SSE 断线或超时只会解除订阅，绝不会取消后台运行中的 `AgentRun`。
:::

## 4. 插件生命周期、Bean 收集与优雅关闭

`JaAgentSolonPlugin` 在 `Constants.LF_IDX_PLUGIN_BEAN_BUILD` 生命周期阶段完成装配，保证业务 `@Configuration` / `@Bean` / `@Component` 声明优先于 Starter 默认值，且 `@Inject` 能够正确注入装配完成的 `AgentRuntime`：

- **可覆盖的单例 Bean**：`AgentStore`、`CredentialResolver`、`RetryPolicy`、`HttpTransport`、`ProviderRegistry`、`LiveEventChannel`、`TurnPlanner`、`ModelRouter`、`CostEstimator`、`ExecutionTraceBridge`、`TokenEstimator`、`SummaryGenerator`、`CompactionStrategy`、`ApprovalPolicy`、`SubRunPolicy`、`Clock`。
- **自动收集的多实例 Bean**：`ModelProvider`、`RunProfile`、`AgentTool`、`@JaTool` 组件、`AgentExtension`、`AgentMiddleware`、`ToolGuardrail`、`ContextContributor`、`PromptSection`、`OutputContract<?>`、`AgentRuntimeCustomizer`（按 `getOrder()` 与 Solon `BeanWrap#index` 排序）。
- **优雅关闭（LIFO）**：Solon 容器停止时，插件按后进先出顺序幂等关闭所有由 Starter 创建的资源（`AgentSseBridge` → `AgentRuntime` → `OkHttpTransport`）。

### 宿主自定义扩展配置示例

```java
import io.github.kongweiguang.ja.agent.skills.SkillsExtension;
import io.github.kongweiguang.ja.agent.skills.source.FileSystemSkillSource;
import io.github.kongweiguang.ja.agent.solon.autoconfigure.AgentRuntimeCustomizer;
import io.github.kongweiguang.ja.agent.store.AgentStore;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentSchema;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentStore;
import java.nio.file.Path;
import javax.sql.DataSource;
import org.noear.solon.annotation.Bean;
import org.noear.solon.annotation.Configuration;

@Configuration
public class JaSolonConfig {

    @Bean
    public AgentStore agentStore(DataSource dataSource) {
        JdbcAgentSchema.install(dataSource);
        return new JdbcAgentStore(dataSource);
    }

    @Bean
    public SkillsExtension skillsExtension() {
        return new SkillsExtension(new FileSystemSkillSource("fs", Path.of("skills")));
    }

    @Bean
    public AgentRuntimeCustomizer customizer() {
        return builder -> builder.enableSubtaskTool(true);
    }
}
```
