<!-- @author kongweiguang -->

# 快速开始

Ja 0.3.0 需要 JDK 21。核心 quickstart 使用内置 Mock provider，不读取密钥，也不访问网络。

## 添加依赖

::: code-group

```xml [Maven]
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-core</artifactId>
  <version>0.3.0</version>
</dependency>
```

```kotlin [Gradle Kotlin DSL]
dependencies {
    implementation("io.github.kongweiguang:ja-agent-core:0.3.0")
}
```

```groovy [Gradle Groovy DSL]
dependencies {
    implementation 'io.github.kongweiguang:ja-agent-core:0.3.0'
}
```

:::

## 零凭据 Mock

以下代码使用 Ja 发布版中的入口、运行句柄与结果类型：

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;

try (AgentRuntime runtime = Ja.agent().model(ModelRef.mock("quickstart")).build()) {
    AgentRun run = runtime.openSession().prompt("Hello from Ja");
    System.out.println(run.result().toCompletableFuture().join().finalMessage().text());
}
```

## 接入真实模型

`ModelRef` 以协议 endpoint 和 credential id 描述路由。凭据由 `CredentialResolver` 在请求时解析；OpenAI 与 Anthropic 的工厂分别使用 `OPENAI_API_KEY` 和 `ANTHROPIC_API_KEY` 作为 credential id。

```java
ModelRef.openAi("gpt-4.1-mini");
ModelRef.openAiResponses("gpt-4.1-mini");
ModelRef.anthropic("claude-sonnet-4-5");
ModelRef.openAiCompatible(
        "deepseek", "deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY");
```

OpenAI-compatible 工厂会将 `/chat/completions` 补到 base URL。兼容网关也可用同一工厂指定自己的 provider、模型名和 credential id。密钥放在环境变量或 Secret Manager，并通过自定义 `CredentialResolver` 读取；不要把密钥写进 `ModelRef` 或提交到仓库。

## 事件流和并发

每个 `AgentRun` 提供 `events()`，返回可回放的 `EventStream<AgentEvent, AgentResult>`。订阅者先收到保留历史，再接收实时事件；`onEvent` 返回的 `AutoCloseable` 可用于取消订阅。流的 `result()` 完成运行结果，`cancel(reason)` 请求协作式取消。

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;

try (AgentRuntime runtime = Ja.agent().model(ModelRef.mock("stream-demo")).build()) {
    AgentRun run = runtime.openSession().prompt("Summarize the incident.");
    run.events().onEvent(event -> {
        // 将带序号的 AgentEvent 编码到应用自己的 SSE / WebSocket 协议。
    });
    var result = run.result().toCompletableFuture().join();
}
```

为每个租户、用户和会话建立独立 `SessionKey`。同一会话按序执行，彼此独立的会话可并发运行：

```java
var key = new SessionKey("tenant-a", "user-42", "session-1");
var session = runtime.openSession(key);
var run = session.prompt("Review the latest deployment.");
```

::: info 运行时生命周期
服务通常创建一个共享 `AgentRuntime`，为请求按 `SessionKey` 打开会话。应用关闭时关闭 runtime；不要为每条消息反复创建线程池和运行时。
:::

## 后续

- [Spring Boot Starter、属性和 SSE](./spring-boot)
- [Solon Starter、属性和 SSE](./solon)
- [模型协议与流式边界](../core/models-and-streaming)
- [JDBC 会话持久化](../integrations/jdbc-store)
