<!-- @author kongweiguang -->

# 快速开始

本页带你从零引入 Ja 1.0，在 5 分钟内跑通：
1. 零凭据 Mock 最小运行；
2. 接入真实大模型（OpenAI / DeepSeek / Anthropic / Gemini）；
3. 注册 `@JaTool` 业务工具并消费实时流式事件；
4. 开启多租户持久化会话与幂等保护。

## 前置要求

- **JDK 21+**（无需 `--enable-preview`）
- **务必开启 `-parameters` 编译参数**：Ja 通过反射读取编译后保留的 Java 参数名来自动生成 `@JaTool` 的 JSON Schema 字段名。

::: code-group

```xml [Maven]
<plugin>
  <groupId>org.apache.maven.plugins</groupId>
  <artifactId>maven-compiler-plugin</artifactId>
  <version>3.13.0</version>
  <configuration>
    <release>21</release>
    <parameters>true</parameters>
  </configuration>
</plugin>
```

```kotlin [Gradle (Kotlin DSL)]
tasks.withType<JavaCompile>().configureEach {
    options.release.set(21)
    options.compilerArgs.add("-parameters")
}
```

:::

## 1. 引入依赖

推荐先导入 `ja-bom` 统一管理 Ja 全系列版本，再按需引入核心或扩展模块：

::: code-group

```xml [Maven (推荐 + BOM)]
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
  <!-- 纯 Java 核心运行时（自动传递 ja-ai） -->
  <dependency>
    <groupId>io.github.kongweiguang</groupId>
    <artifactId>ja-agent-core</artifactId>
  </dependency>

  <!-- 核心仅依赖 slf4j-api，应用按需引入日志实现 -->
  <dependency>
    <groupId>ch.qos.logback</groupId>
    <artifactId>logback-classic</artifactId>
    <version>1.5.18</version>
  </dependency>
</dependencies>
```

```kotlin [Gradle (Kotlin DSL)]
dependencies {
    implementation(platform("io.github.kongweiguang:ja-bom:1.0.0"))
    implementation("io.github.kongweiguang:ja-agent-core")
    implementation("ch.qos.logback:logback-classic:1.5.18")
}
```

```groovy [Gradle (Groovy DSL)]
dependencies {
    implementation platform('io.github.kongweiguang:ja-bom:1.0.0')
    implementation 'io.github.kongweiguang:ja-agent-core'
    implementation 'ch.qos.logback:logback-classic:1.5.18'
}
```

:::

::: tip 使用 Spring Boot 或 Solon？
如果你的项目基于 Spring Boot 3.5 或 Solon 4.1，可以直接引入 `ja-agent-spring-boot-starter` 或 `ja-agent-solon-starter`，详见 [Spring Boot 集成](/guide/spring-boot) 与 [Solon 集成](/guide/solon)。
:::

## 2. 五行代码跑通（零凭据 Mock）

无需任何 API Key，先验证本地环境与运行时链路：

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.ai.model.ModelRef;

public class QuickstartMock {
    public static void main(String[] args) {
        try (AgentRuntime runtime = Ja.agent()
                .model(ModelRef.mock("quickstart"))
                .build()) {
            AgentRun<String> run = runtime.openSession().prompt("Hello from Ja");
            AgentResult<String> result = run.result().toCompletableFuture().join();
            if (result.isSuccess() && result.finalMessage() != null) {
                System.out.println(result.finalMessage().text());
            }
        }
    }
}
```

如果只是一次性脚本式问答，也可以直接调用静态门面：

```java
String answer = Ja.quickChat(ModelRef.mock("quickstart"), "用一句话介绍 Ja");
```

## 3. 接入真实大模型

`ModelRef` 只声明模型协议、端点和**凭据标识（`credentialId`）**，**绝不保存明文 API Key**。运行时默认通过 `Credentials.fromEnvironment()` 从对应环境变量读取密钥。

::: code-group

```java [OpenAI (Chat Completions)]
// 需设置环境变量: OPENAI_API_KEY
ModelRef model = ModelRef.openAi("gpt-4.1-mini");
```

```java [OpenAI (Responses API)]
// 需设置环境变量: OPENAI_API_KEY
ModelRef model = ModelRef.openAiResponses("gpt-4.1-mini");
```

```java [DeepSeek / OpenAI 兼容网关]
// 需设置环境变量: DEEPSEEK_API_KEY
// baseUrl 传入 "/v1" 时会自动补齐 "/chat/completions"
ModelRef model = ModelRef.openAiCompatible(
        "deepseek",
        "deepseek-chat",
        "https://api.deepseek.com/v1",
        "DEEPSEEK_API_KEY");
```

```java [Anthropic (Claude)]
// 需设置环境变量: ANTHROPIC_API_KEY
ModelRef model = ModelRef.anthropic("claude-sonnet-4-5");
```

```java [Google Gemini]
// 需设置环境变量: GEMINI_API_KEY
ModelRef model = ModelRef.gemini("gemini-2.5-flash");
```

:::

## 4. 添加业务工具与实时流式输出

下面演示一个完整的最小实用 Agent：
- 定义一个带 `@JaTool` 和 `@JaParam` 的订单查询工具（自动注入 `ToolCallContext` 获取租户 ID）；
- 使用 `JsonlAgentStore` 将会话持久化到本地目录；
- 使用 `RunRequest` 传入幂等键 `operationKey`；
- 通过 Java 21 `switch` 模式匹配实时订阅流式文本、思考过程与工具执行进度。

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.AgentSession;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.event.AgentEvent;
import io.github.kongweiguang.ja.agent.run.AgentResult;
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

public class StreamingOrderAgent {

    public static class OrderTools {
        @JaTool(
                name = "query_order",
                description = "按订单号查询当前状态和金额",
                readOnly = true,
                concurrencySafe = true)
        public String queryOrder(
                @JaParam(description = "订单编号，例如 ORD-1024") String orderId,
                ToolCallContext ctx) { // 由 Ja 自动注入，不会暴露给模型 Schema
            String tenantId = ctx.sessionKey().tenantId();
            return "tenant=" + tenantId + ", order=" + orderId + ", status=PAID, amount=128.00";
        }
    }

    public static void main(String[] args) throws Exception {
        ModelRef model = ModelRef.openAiCompatible(
                "deepseek", "deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY");

        // 1. 应用级共享 AgentRuntime（启动创建、关闭销毁）
        try (AgentRuntime runtime = Ja.agent()
                .model(model)
                .systemPrompt("你是一个严谨的订单客服助手，查询数据前必须调用工具，禁止编造结果。")
                .toolsFromObject(new OrderTools())
                .store(new JsonlAgentStore(Path.of(".ja-sessions")))
                .build()) {

            // 2. 用服务端校验过的租户与用户身份打开会话
            SessionKey key = new SessionKey("tenant-acme", "user-42", "session-001");
            AgentSession session = runtime.openSession(key);

            // 3. 发起运行并绑定幂等 operationKey（网络重试时直接复用已有运行）
            AgentRun<String> run = session.start(RunRequest.<String>builder()
                    .text("帮我查一下订单 ORD-1024 的当前状态。")
                    .operationKey("req-2026-001")
                    .build());

            // 4. 实时消费事件流（注意回调参数为 SequencedEvent<AgentEvent>）
            try (AutoCloseable sub = run.events().onEvent(sequenced -> {
                switch (sequenced.event()) {
                    case AgentEvent.MessageDelta delta -> {
                        if (delta.delta() instanceof AssistantMessageEvent.ThinkingDelta t) {
                            System.out.print("[思考] " + t.delta());
                        } else if (delta.delta() instanceof AssistantMessageEvent.TextDelta text) {
                            System.out.print(text.delta());
                        }
                    }
                    case AgentEvent.ToolExecutionStart start ->
                            System.out.println("\n[调用工具] " + start.toolName() + " args=" + start.arguments());
                    case AgentEvent.ToolExecutionEnd end ->
                            System.out.println("[工具返回] " + end.toolName() + " error=" + end.result().isError());
                    case AgentEvent.RunFailed failed ->
                            System.err.println("\n[运行失败] " + failed.error().getMessage());
                    default -> {
                    }
                }
            })) {
                AgentResult<String> result = run.result().toCompletableFuture().join();
                System.out.println("\n--- 完成状态: " + result.state()
                        + "，轮次: " + result.turnCount()
                        + "，总 Token: " + result.usage().totalTokens() + " ---");
            }
        }
    }
}
```

::: warning 两个最常见的入门注意点
1. **`run.events().onEvent(...)` 接收的是 `SequencedEvent<AgentEvent>`**，需要调用 `sequenced.event()` 取出具体事件再做 `switch` 匹配。
2. **不要把 `SessionKey` 的构建交给客户端透传参数**：务必先在服务端鉴权，再由可信的 `tenantId` 和 `userId` 拼装 `SessionKey`。
:::

## 5. 按需演进你的应用

跑通最小示例后，你可以按下面路径逐步叠加能力，而无需推翻既有代码：

| 演进需求 | 对应文档 |
| --- | --- |
| 接入 Spring Boot / Solon 自动装配与前端可重连 SSE | [Spring Boot 集成](/guide/spring-boot) · [Solon 集成](/guide/solon) |
| 高危工具先人工审批，或让 Agent 主动向用户发起表单提问 | [HITL 审批与交互提问](/core/hitl-approval) |
| 把推理输出直接解码为强类型 Java Record | [强类型结构化输出](/core/structured-output) |
| 多节点共享数据库持久化、崩溃自动恢复与 `OUTCOME_UNKNOWN` 核对 | [持久化状态机与崩溃恢复](/core/durability-and-recovery) · [JDBC 持久化](/integrations/jdbc-store) |
| 接入 MCP 远程工具、文件系统/JDBC 懒加载 Skills、本地/Docker 工作区 | [扩展体系总览](/integrations/overview) |
| 编写无需 API Key 的确定性单元与契约测试 | [确定性测试与 Testkit](/reference/testing-and-testkit) |
