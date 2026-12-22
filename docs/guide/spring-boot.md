<!-- @author kongweiguang -->

# Spring Boot 集成

`ja-agent-spring-boot-starter` 为 **Spring Boot 3.5**（基线 `3.5.14`）提供开箱即用的自动装配能力，同时严格保持 `ja-ai` 与 `ja-agent-core` 的零 Spring 依赖。

引入 Starter 后，你可以：
- 通过 `application.yml` 中的 `ja.agent.*` 声明模型、存储、压缩、预算、重试、死循环保护、准入限流、审批、子任务、附件和 SSE 参数；
- 在任意 Spring `@Component` / `@Service` 上标注 `@JaTool`，由代理感知扫描器自动注册为工具；
- 直接声明 `AgentStore`、`AgentExtension`、`AgentMiddleware`、`ToolGuardrail`、`RunProfile` 等 Bean，Starter 自动收集并装配进全局共享的 `AgentRuntime`；
- 在 Spring MVC 控制器中直接注入 `AgentSseBridge`，提供支持 `Last-Event-ID` 断线续传且**断线不取消后台运行**的 SSE 端点。

## 1. 引入依赖

```xml
<dependencies>
  <!-- Ja Spring Boot Starter（自动引入 ja-ai 与 ja-agent-core） -->
  <dependency>
    <groupId>io.github.kongweiguang</groupId>
    <artifactId>ja-agent-spring-boot-starter</artifactId>
    <version>1.0.0</version>
  </dependency>

  <!-- 如需暴露 SSE 端点，引入 Spring Web MVC -->
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
  </dependency>
</dependencies>
```

## 2. 最小配置与常用 `application.yml`

```yaml
ja:
  agent:
    enabled: true
    system-prompt: "你是一个严谨的后端业务助手。"
    max-turns: 16
    auto-recovery: true
    model:
      provider: deepseek
      name: deepseek-chat
      api: openai-completions
      endpoint: https://api.deepseek.com/v1/chat/completions
      credential-id: DEEPSEEK_API_KEY
      thinking-level: OFF
      max-tokens: 4096
    store:
      type: JSONL                 # MEMORY | JSONL（使用 JDBC 时直接声明 AgentStore Bean 即可）
      directory: ./data/ja-sessions
    compaction:
      enabled: true
      context-window-tokens: 128000
      output-reserve-tokens: 8192
      auto-compact-threshold: 0.80
      summary:
        mode: DETERMINISTIC       # DETERMINISTIC | MODEL | AUTO
    sse:
      buffer-size: 256
      heartbeat-interval: 15s
      max-timeout: 10m
```

::: tip 关于 `endpoint` 自动推导
不填写 `ja.agent.model.endpoint` 时，Starter 会根据 `ja.agent.model.api` 自动填入官方默认地址：
- `openai-completions` → `https://api.openai.com/v1/chat/completions`
- `openai-responses` → `https://api.openai.com/v1/responses`
- `anthropic-messages` → `https://api.anthropic.com/v1/messages`
- `google-gemini` → `https://generativelanguage.googleapis.com/v1beta`
- `mock` → `http://localhost/mock`

API Key 优先使用环境变量（由 `credential-id` 指定）；若同时设置了 `ja.agent.model.api-key`，仅用于本地开发覆盖（日志与 JSON 序列化均会自动脱敏），**生产环境请勿将明文密钥写入配置文件**。
:::

## 3. 注册 `@JaTool` 与暴露可重连 SSE 接口

### 声明工具 Bean

`JaToolBeanScanner` 实现了 `BeanPostProcessor`（最低优先级，确保在 Spring AOP 代理创建之后执行），会自动扫描容器中的 `@JaTool` 方法。对于 `@Transactional` 或自定义切面代理的 Bean，会优先保留代理调用链，仅在代理丢失注解时回退到单例目标对象（绝不拆解非单例代理）。

```java
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import org.springframework.stereotype.Component;

@Component
public class OrderTools {

    @JaTool(name = "query_order", description = "查询订单状态", readOnly = true)
    public String queryOrder(
            @JaParam(description = "订单编号") String orderId,
            ToolCallContext ctx) {
        return "tenant=" + ctx.sessionKey().tenantId() + ", order=" + orderId + ", status=PAID";
    }
}
```

### 暴露可重连 SSE 控制器

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.run.RunKey;
import io.github.kongweiguang.ja.agent.run.RunRequest;
import io.github.kongweiguang.ja.agent.session.SessionKey;
import io.github.kongweiguang.ja.agent.spring.web.AgentSseBridge;
import java.time.Duration;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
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

    public record ChatReq(String sessionId, String prompt, String operationKey) {}

    @PostMapping(path = "/api/chat", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter startChat(
            @RequestBody ChatReq req,
            @RequestHeader(name = "Last-Event-ID", required = false) String lastEventId) {
        // 生产环境应从认证上下文提取可信 tenantId 与 userId
        SessionKey key = new SessionKey("tenant-acme", "user-42", req.sessionId());
        AgentRun<String> run = runtime.openSession(key).start(RunRequest.<String>builder()
                .text(req.prompt())
                .operationKey(req.operationKey())
                .build());
        return sseBridge.bridge(run, lastEventId, Duration.ofMinutes(5));
    }

    @GetMapping(path = "/api/sessions/{sessionId}/runs/{runId}/events",
            produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter reconnect(
            @PathVariable String sessionId,
            @PathVariable String runId,
            @RequestHeader(name = "Last-Event-ID", required = false) String lastEventId) {
        RunKey runKey = new RunKey(new SessionKey("tenant-acme", "user-42", sessionId), runId);
        return sseBridge.bridge(runKey, lastEventId, Duration.ofMinutes(5));
    }
}
```

### `AgentSseBridge` 工作机制

`AgentSseBridge` 是基于核心 `EventDelivery` 的薄适配层，具备以下生产级特性：

- **三段式游标 `Last-Event-ID`**：每帧 ID 格式为 `journalCursor:streamEpoch:liveSequence`（例如 `4:1:12`）。重连时先订阅实时通道、再按页（每页 100 条）重放持久化里程碑并自动去重，无缝衔接实时流；畸形或非法游标自动安全回退到 `0:0:0`。
- **每连接独立有界缓冲**：每个 SSE 连接拥有独立 `ArrayBlockingQueue`（默认 `256`）与专属虚拟线程写循环。慢客户端不会阻塞模型输出或其他连接；缓冲溢出时发送显式 `stream.gap` 帧通知前端刷新快照。
- **自动心跳与终态收口**：空闲期间按 `ja.agent.sse.heartbeat-interval`（默认 `15s`）发送 `event: heartbeat` / `data: {}` 保活；遇到 `run.completed`、`run.failed`、`run.suspended`、`tool.outcome_unknown` 时自动完成 `SseEmitter`。
- **断线保活不取消**：客户端关闭浏览器、网络中断、超时或应用关闭 `bridge.close()` 时，仅解除订阅句柄，**绝不取消后台正在执行的 `AgentRun`**。

## 4. 自动装配机制与 SPI 扩展点

Starter 通过 3 个自动配置类完成装配（全部受 `ja.agent.enabled=true` 控制）：

1. **`JaAgentObservabilityAutoConfiguration`**（优先于主配置）：当 classpath 存在 `ja-agent-observability` 与 `MeterRegistry` Bean 且 `ja.agent.observability.enabled=true` 时，自动装配 `ObservabilityMiddleware`（缺少 `ObservationRegistry` 时优雅降级为纯指标模式）。
2. **`JaAgentAutoConfiguration`**：按需注册默认 Bean（均带 `@ConditionalOnMissingBean`），并自动收集宿主容器中的所有扩展 Bean。
3. **`JaAgentWebAutoConfiguration`**：当 classpath 存在 Spring MVC `SseEmitter` 与 `EventDelivery` 时，自动装配 `AgentSseBridge`。

### 宿主声明即可自动接入的 Bean

| Bean 类型 | 收集方式 | 用途 |
| --- | --- | --- |
| `AgentStore` | 单 Bean 覆盖 | 替换默认的 Memory/JSONL，例如装配 `JdbcAgentStore` |
| `CredentialResolver` / `RetryPolicy` / `HttpTransport` / `ProviderRegistry` | 单 Bean 覆盖 | 自定义凭据中心（Vault/KMS）、重试或网络代理 |
| `ModelProvider` | 多 Bean 排序收集 | 追加或覆盖内置模型协议适配器 |
| `AgentTool` / `@JaTool` Bean | 多 Bean 排序收集 | 注册编程式或注解式工具 |
| `AgentExtension` | 多 Bean 排序收集 | 挂载 `McpExtension`、`SkillsExtension`、`WorkspaceExtension` 等 |
| `AgentMiddleware` | 多 Bean 排序收集 | 挂载拦截中间件（含自动装配的 `ObservabilityMiddleware`） |
| `ToolGuardrail` | 多 Bean 排序收集 | 挂载全局工具安全守卫 |
| `ContextContributor` / `PromptSection` | 多 Bean 排序收集 | 注入动态上下文或静态提示词分段 |
| `RunProfile` / `OutputContract<?>` | 多 Bean 排序收集 | 预注册多套运行配置模板与结构化输出契约 |
| `TurnPlanner` / `ModelRouter` / `CostEstimator` / `ExecutionTraceBridge` | 单 Bean 覆盖 | 定制路由、成本估算、每轮规划或 OTel 追踪桥接 |
| `TokenEstimator` / `SummaryGenerator` / `CompactionStrategy` | 单 Bean 覆盖 | 定制 Token 估算、摘要生成器或压缩策略 |
| `ApprovalPolicy` / `SubRunPolicy` / `LiveEventChannel` / `Clock` | 单 Bean 覆盖 | 覆盖审批策略、子任务策略、事件通道或测试时钟 |
| `AgentRuntimeCustomizer` | 多 Bean 按 `@Order` 排序 | 在 `builder.build()` 前执行最后一步编程式定制 |

### 典型生产组合配置示例

```java
import io.github.kongweiguang.ja.agent.observability.JaObservability;
import io.github.kongweiguang.ja.agent.skills.SkillsExtension;
import io.github.kongweiguang.ja.agent.skills.source.FileSystemSkillSource;
import io.github.kongweiguang.ja.agent.spring.autoconfigure.AgentRuntimeCustomizer;
import io.github.kongweiguang.ja.agent.store.AgentStore;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentSchema;
import io.github.kongweiguang.ja.agent.store.jdbc.JdbcAgentStore;
import io.github.kongweiguang.ja.agent.trace.ExecutionTraceBridge;
import io.github.kongweiguang.ja.agent.workspace.WorkspaceExtension;
import io.github.kongweiguang.ja.agent.workspace.WorkspacePolicy;
import io.github.kongweiguang.ja.agent.workspace.local.LocalWorkspaceProvider;
import java.nio.file.Path;
import javax.sql.DataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class JaProductionConfig {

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
    public WorkspaceExtension workspaceExtension() {
        var provider = LocalWorkspaceProvider.sandboxed(
                Path.of(".ja-workspaces"), WorkspacePolicy.defaults());
        return new WorkspaceExtension(provider);
    }

    @Bean
    public ExecutionTraceBridge executionTraceBridge() {
        return JaObservability.otelTraceBridge();
    }

    @Bean
    public AgentRuntimeCustomizer runtimeCustomizer() {
        return builder -> builder.enableAskUserTool(true);
    }
}
```

## 5. `ja.agent.*` 完整配置参考

### 核心顶层配置

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `ja.agent.enabled` | `boolean` | `true` | 是否启用 Ja 自动装配 |
| `ja.agent.system-prompt` | `String` | `""` | 默认系统提示词 |
| `ja.agent.default-profile` | `String` | `null` | 默认激活的 `RunProfile` ID |
| `ja.agent.max-turns` | `int` | `16` | 单次 Run 最大推理轮次 |
| `ja.agent.shutdown-timeout` | `Duration` | `15s` | 关闭 `AgentRuntime` 的最大等待时间 |
| `ja.agent.executing-claim-lease` | `Duration` | `60s` | 执行租约有效期（崩溃恢复判定基准） |
| `ja.agent.auto-recovery` | `boolean` | `false` | 是否启动后台崩溃恢复扫描器 |
| `ja.agent.recovery-interval` | `Duration` | `30s` | 恢复扫描周期 |
| `ja.agent.max-cached-sessions` | `int` | `1024` | 内存会话句柄缓存上限 |
| `ja.agent.steering-mode` | `QueueDrainMode` | `ONE_AT_A_TIME` | Steering 队列消费模式（`ONE_AT_A_TIME` / `ALL`） |
| `ja.agent.follow-up-mode` | `QueueDrainMode` | `ONE_AT_A_TIME` | Follow-up 队列消费模式（`ONE_AT_A_TIME` / `ALL`） |

### 模型与存储（`model.*` / `store.*` / `retry.*`）

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `ja.agent.model.provider` | `String` | `openai` | 模型提供商标识 |
| `ja.agent.model.name` | `String` | `gpt-4.1-mini` | 模型名称 |
| `ja.agent.model.api` | `String` | `openai-completions` | 协议标识（`openai-completions` / `openai-responses` / `anthropic-messages` / `google-gemini` / `mock`） |
| `ja.agent.model.endpoint` | `URI` | 按 `api` 自动推导 | 自定义网关地址 |
| `ja.agent.model.credential-id` | `String` | `OPENAI_API_KEY` | 凭据解析键名 |
| `ja.agent.model.api-key` | `String` | `null` | 本地开发覆盖密钥（自动脱敏，生产勿硬编码） |
| `ja.agent.model.thinking-level` | `ThinkingLevel` | `OFF` | 推理思考深度（`OFF` / `LOW` / `MEDIUM` / `HIGH`） |
| `ja.agent.model.max-tokens` | `Integer` | `null`（回退 `4096`） | 最大输出 Token |
| `ja.agent.store.type` | `StoreType` | `MEMORY` | 默认内置存储类型：`MEMORY` / `JSONL` |
| `ja.agent.store.directory` | `String` | `${java.io.tmpdir}/ja-agent-sessions` | `JSONL` 模式落盘目录 |
| `ja.agent.retry.max-attempts` | `int` | `3` | HTTP/流式可重试错误最大尝试次数 |
| `ja.agent.retry.initial-delay` | `Duration` | `300ms` | 指数退避初始延迟 |
| `ja.agent.retry.max-delay` | `Duration` | `10s` | 指数退避最大延迟 |

### 上下文压缩（`compaction.*`）

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `ja.agent.compaction.enabled` | `boolean` | `true` | 是否开启自动上下文压缩 |
| `ja.agent.compaction.context-window-tokens` | `int` | `128000` | 模型上下文窗口 Token 上限 |
| `ja.agent.compaction.output-reserve-tokens` | `int` | `8192` | 为模型输出预留的 Token 数 |
| `ja.agent.compaction.auto-compact-threshold` | `double` | `0.80` | 触发自动压缩的窗口占用阈值 |
| `ja.agent.compaction.keep-recent-turns` | `int` | `4` | 压缩时至少保留的最近轮次数 |
| `ja.agent.compaction.keep-recent-tokens` | `int` | `16384` | 压缩时保留最近消息的 Token 预算 |
| `ja.agent.compaction.target-utilization` | `double` | `0.55` | 压缩后的目标窗口占用比例 |
| `ja.agent.compaction.safety-margin-tokens` | `int` | `2048` | 安全缓冲余量 |
| `ja.agent.compaction.pruning.enabled` | `boolean` | `true` | 是否开启 Tier-1 旧工具输出裁剪 |
| `ja.agent.compaction.pruning.protect-recent-tokens` | `int` | `8192` | 保护最近工具输出不被裁剪的 Token 范围 |
| `ja.agent.compaction.pruning.max-preview-chars` | `int` | `1200` | 裁剪后保留的预览字符数 |
| `ja.agent.compaction.summary.mode` | `SummaryMode` | `DETERMINISTIC` | 摘要模式：`DETERMINISTIC` / `MODEL` / `AUTO` |
| `ja.agent.compaction.summary.max-tokens` | `int` | `3072` | 摘要最大输出 Token |
| `ja.agent.compaction.summary.max-calls` | `int` | `4` | 分块摘要最大模型调用次数 |
| `ja.agent.compaction.summary.model-*` | 多个字段 | `null` | 可选独立摘要模型（`model-provider` / `model-name` / `model-api` / `model-endpoint` / `model-credential-id`） |
| `ja.agent.compaction.overflow-recovery.enabled` | `boolean` | `true` | 超窗报错后是否自动触发 Tier-3 应急压缩重试 |
| `ja.agent.compaction.overflow-recovery.max-attempts` | `int` | `1` | 单轮超窗应急恢复最大次数 |

### 治理、审批、子任务、附件、SSE 与可观测性

| 配置分组 | 关键配置项及默认值 |
| --- | --- |
| `ja.agent.budget.*` | `max-model-calls` / `max-tool-calls` / `max-input-tokens` / `max-output-tokens` / `max-total-tokens` / `max-active-duration` / `deadline` / `max-cost-amount` + `max-cost-currency`（默认均 `null` 不限制） |
| `ja.agent.tool-execution.*` | `timeout=30s`、`mode=PARALLEL`（`PARALLEL`/`SEQUENTIAL`）、`max-concurrent=8`、`max-replay-attempts=1` |
| `ja.agent.loop-guard.*` | `enabled=true`、`window-size=8`、`repeat-threshold=3`、`consecutive-failure-threshold=3`、`exempt-tools=[ask_user, wait_subtasks]` |
| `ja.agent.prompt-cache.*` | `mode=OFF`（`OFF`/`AUTO`/`EPHEMERAL`/`EXTENDED`）、`cache-key=null`、`retention=null`、`cache-system-prompt=false`、`cache-tools=false`、`cache-history-breakpoint=false` |
| `ja.agent.admission.*` | `max-global-concurrent-runs=64`、`max-tenant-concurrent-runs=16`、`max-concurrent-tools-per-run=4`、`max-global-concurrent-tools=32`、`acquire-timeout=10s` |
| `ja.agent.approval.*` | `timeout=24h`、`policy-revision=v1`、`required-tools=[]` |
| `ja.agent.subrun.*` | `max-depth=2`、`max-concurrent-children=4`、`inherit-attachments=false`、`enable-subtask-tool=false`、`allowed-tools=[]` |
| `ja.agent.attachments.*` | `max-file-bytes=10485760`（10 MiB）、`max-request-bytes=26214400`（25 MiB）、`max-attachments-per-message=8`、`max-attachments-per-request=16` |
| `ja.agent.sse.*` | `buffer-size=256`、`heartbeat-interval=15s`、`max-timeout=10m` |
| `ja.agent.observability.*` | `enabled=true`、`metrics-enabled=true`、`tracing-enabled=false`、`histogram-enabled=false`、`allowed-providers=[openai, anthropic, mock]`、`allowed-models=[]`、`allowed-tool-names=[]` |
