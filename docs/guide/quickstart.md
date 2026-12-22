<!-- @author kongweiguang -->

# 快速开始

这一页用五个递增的小例子带你把 Ja 跑起来：从零凭据的本地 Mock，到多轮持久化对话、自定义工具、实时流式输出，最后讲清楚多用户并发怎么写。

## 环境要求与安装

Ja `0.3.1` 需要 **JDK 21+**（不需要 `--enable-preview`），推荐 **Maven 3.9+** 或 Gradle 8+。

按项目类型选一个入口依赖即可：

| 你在做什么项目 | 推荐引入 | 包含什么 |
| --- | --- | --- |
| 纯 Java 后端 / CLI / 自己装配容器 | `ja-agent-core` | 核心运行时、模型适配器（自动拉入 `ja-ai`）、Memory / JSONL 存储 |
| Spring Boot 3.5 服务 | `ja-agent-spring-boot-starter` | 自动装配、`@JaTool` 扫描、可选可观测性与可重连 SSE |
| Solon 4.1 服务 | `ja-agent-solon-starter` | SPI 自动装配、`@JaTool` 扫描、可选可观测性与 `solon-web-sse` SSE |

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

```groovy [Gradle Groovy DSL]
dependencies {
    implementation 'io.github.kongweiguang:ja-agent-core:0.3.1'
}
```

:::

::: tip 编译时务必保留参数名
如果后面要使用 `@JaTool` 注解定义工具，请在 `maven-compiler-plugin` 里加上 `<parameters>true</parameters>`，Ja 才能根据 Java 参数名生成 JSON Schema 字段名。
:::

---

## 第 1 步：用 Mock 跑通第一个 Agent

无需 API Key，也不用联网。先确认依赖和 JDK 21 环境能正常跑起来：

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.run.AgentResult;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;

public class HelloJa {
    public static void main(String[] args) {
        try (AgentRuntime runtime = Ja.agent()
                .model(ModelRef.mock("quickstart"))
                .systemPrompt("你是一个简洁的后端助手。")
                .build()) {
            AgentRun run = runtime.openSession().prompt("你好，Ja！");
            AgentResult result = run.result().toCompletableFuture().join();
            System.out.println(result.finalMessage().text());
        }
    }
}
```

如果只是一次性短调用，也可以直接用门面方法：

```java
AgentResult result = Ja.quickChat(ModelRef.mock("quickstart"), "你好，Ja！");
System.out.println(result.finalMessage().text());
```

---

## 第 2 步：接入真实模型与多轮会话持久化

接下来换成一个真实模型（这里以 DeepSeek 为例，OpenAI / Anthropic 写法见下方提示），并挂上 `JsonlSessionStore`，让程序重启后依然记得上一轮说过的话。

先在终端里设置环境变量：

```bash
export DEEPSEEK_API_KEY=your_api_key
```

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.application.AgentSession;
import io.github.kongweiguang.ja.agent.domain.run.AgentResult;
import io.github.kongweiguang.ja.agent.domain.session.SessionKey;
import io.github.kongweiguang.ja.agent.infrastructure.store.JsonlSessionStore;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;
import java.nio.file.Path;

public class PersistentChat {
    public static void main(String[] args) {
        ModelRef model = ModelRef.openAiCompatible(
                "deepseek",
                "deepseek-chat",
                "https://api.deepseek.com/v1",
                "DEEPSEEK_API_KEY");

        SessionKey key = new SessionKey("tenant-demo", "alice", "note-session-1");
        Path storeDir = Path.of(".ja-sessions");

        // 第一轮对话
        try (AgentRuntime runtime = Ja.agent()
                .model(model)
                .systemPrompt("你是一个帮用户整理工作笔记的助手。")
                .sessionStore(new JsonlSessionStore(storeDir))
                .build()) {
            AgentSession session = runtime.openSession(key);
            AgentResult r1 = session.prompt("我叫林川，今天要准备 Java 21 虚拟线程分享。")
                    .result().toCompletableFuture().join();
            System.out.println("第 1 轮：" + r1.finalMessage().text());
        }

        // 模拟进程重启：重新创建 runtime，只要 SessionKey 和目录不变就能接上历史
        try (AgentRuntime runtime = Ja.agent()
                .model(model)
                .systemPrompt("你是一个帮用户整理工作笔记的助手。")
                .sessionStore(new JsonlSessionStore(storeDir))
                .build()) {
            AgentSession session = runtime.openSession(key);
            AgentResult r2 = session.prompt("我叫什么？今天要准备什么？")
                    .result().toCompletableFuture().join();
            System.out.println("第 2 轮：" + r2.finalMessage().text());
        }
    }
}
```

运行后 `.ja-sessions/` 目录下会按 `(tenantId, userId, sessionId)` 做分区落盘，每个会话独立存储为 JSONL 文件，包含追加式历史节点与版本号。

::: tip 切换其他模型
- OpenAI Chat Completions：`ModelRef.openAi("gpt-4.1-mini")`（读 `OPENAI_API_KEY`）
- OpenAI Responses：`ModelRef.openAiResponses("gpt-4.1-mini")`（读 `OPENAI_API_KEY`）
- Anthropic Claude：`ModelRef.anthropic("claude-sonnet-4-5")`（读 `ANTHROPIC_API_KEY`）
- 本地 Ollama / vLLM：继续使用 `ModelRef.openAiCompatible("ollama", "qwen2.5", "http://localhost:11434/v1", "OLLAMA_API_KEY")`

`ModelRef` 只记录 `credentialId`（环境变量名或密钥 ID），不存放明文密钥。
:::

---

## 第 3 步：给 Agent 加上第一个工具

用 `@JaTool` 标注公开方法，再用 `.toolsFromObject(...)` 注册进去。Ja 会自动根据参数类型生成 JSON Schema，并在模型发起调用时校验参数、执行方法、把结果喂回模型继续推理。

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.tool.JaParam;
import io.github.kongweiguang.ja.agent.domain.tool.JaTool;
import io.github.kongweiguang.ja.ai.domain.model.ModelRef;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;

public class ToolExample {
    public static class TimeTools {
        @JaTool(
                name = "current_time",
                description = "查询指定时区的当前时间",
                readOnly = true)
        public String currentTime(
                @JaParam(description = "IANA 时区，例如 Asia/Shanghai 或 UTC") String timezone) {
            return ZonedDateTime.now(ZoneId.of(timezone))
                    .format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
        }
    }

    public static void main(String[] args) {
        ModelRef model = ModelRef.openAiCompatible(
                "deepseek", "deepseek-chat", "https://api.deepseek.com/v1", "DEEPSEEK_API_KEY");

        try (AgentRuntime runtime = Ja.agent()
                .model(model)
                .toolsFromObject(new TimeTools())
                .build()) {
            var result = runtime.openSession()
                    .prompt("帮我查一下上海和伦敦现在分别是几点。")
                    .result().toCompletableFuture().join();
            System.out.println(result.finalMessage().text());
        }
    }
}
```

注意 `@JaParam` 没有 `name` 属性，参数名来自编译期 `-parameters` 保留的字节码元数据。

---

## 第 4 步：完整的最小流式 Agent 示例

如果不想等整段回答生成完才看到结果，下面是一份可以直接复制运行的完整 `StreamingAgent.java`——从构建 `AgentRuntime`、订阅实时事件流、逐字打印输出到打印结束统计都在一个 `main` 方法里：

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
        // 先在终端执行: export DEEPSEEK_API_KEY=your_api_key
        // 想免 Key 验证流程，可换成 ModelRef.mock("quickstart")（默认 Mock 无脚本输出，需要流式文案可配合 MockModelProvider#enqueueText）
        ModelRef model = ModelRef.openAiCompatible(
                "deepseek",
                "deepseek-chat",
                "https://api.deepseek.com/v1",
                "DEEPSEEK_API_KEY");

        try (AgentRuntime runtime = Ja.agent()
                .model(model)
                .systemPrompt("你是一个简洁的后端助手。")
                .build()) {
            AgentRun run = runtime.openSession()
                    .prompt("用 3 句话介绍一下 Java 21 虚拟线程适合什么场景。");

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
                            System.out.println("\n[调用工具] " + start.toolName());
                    case AgentEvent.ToolExecutionEnd end ->
                            System.out.println("[工具结束] " + end.toolName() + " error=" + end.result().isError());
                    case AgentEvent.RunFailed failed ->
                            System.err.println("\n[运行失败] " + failed.error().getMessage());
                    default -> {
                    }
                }
            })) {
                AgentResult result = run.result().toCompletableFuture().join();
                System.out.printf("%n%n[完成] state=%s turns=%d totalTokens=%d%n",
                        result.state(), result.turns(), result.totalUsage().totalTokens());
            }
        }
    }
}
```

运行后的控制台输出示例：

```text
Java 21 虚拟线程适合高并发、I/O 密集型的后端服务，例如数据库查询、HTTP 调用和 RPC 转发。
它可以用接近同步代码的写法支撑大量并发连接，同时避免传统平台线程的高内存占用。
如果是 CPU 密集型计算，仍应使用固定大小的线程池或并行流。

[完成] state=COMPLETED turns=1 totalTokens=128
```

- 在 `Ja.agent()` 里加上 `.toolsFromObject(new TimeTools())` 后，同一段订阅代码会自动实时打印工具调用的开始与结束。
- `run.events()` 会先回放已产生的事件，再推送实时事件；关闭 `sub` 只会取消当前订阅者，**不会**中止后台正在跑的 `AgentRun`。客户端断线后带着上次收到的序号重新订阅即可续传。

---

## 第 5 步：多用户并发与 Web 接入

在服务端应用里，正确的用法是：

- **整个应用只创建一个 `AgentRuntime`**，随应用启动构建、退出时关闭。
- **每个请求按授权后的身份打开 `AgentSession`**：`runtime.openSession(new SessionKey(tenantId, userId, sessionId))`。
- **同一个 `SessionKey` 自动串行**，防止并发写乱同一条对话；**不同 `SessionKey` 在 JDK 21 虚拟线程上完全并行**。

```java
// 应用启动时构建一次（单例）
AgentRuntime runtime = Ja.agent()
        .model(model)
        .toolsFromObject(new TimeTools())
        .sessionStore(jdbcStore)
        .build();

// 处理 HTTP 请求时
SessionKey key = new SessionKey(authenticatedTenantId, authenticatedUserId, sessionId);
AgentRun run = runtime.openSession(key).prompt(userInput);
```

如果你用 Spring Boot 或 Solon，不需要自己手写装配和 SSE 推送：

- **Spring Boot 3.5**：引入 `ja-agent-spring-boot-starter`，看 [Spring Boot 集成](./spring-boot)。
- **Solon 4.1**：引入 `ja-agent-solon-starter`，看 [Solon 集成](./solon)。

---

## 接下来

- [Ja 是什么？](./what-is-ja) —— 理解 8 个模块的分工与设计取舍
- [AI 编程 Skill](./ai-skill) —— 把 `SKILL.md` 放进项目，让编程助手按正确 API 写 Ja 代码
- [运行时与双层循环](/core/runtime-and-loop) —— `steer` / `followUp`、取消和 8 条核心不变量
- [工具、中间件与安全守卫](/core/tools-and-guardrails) —— 用 `ToolGuardrail` 控权限、用 `AgentMiddleware` 做拦截
- [HITL 人工审批](/core/hitl-approval) —— 敏感工具执行前挂起，人工批准后再续跑
- [强类型结构化输出](/core/structured-output) —— 一行 `OutputContracts.forRecord(...)` 直接拿到 Java Record
- [JDBC 持久化](/integrations/jdbc-store) —— 生产环境接入 PostgreSQL 16 / MySQL 8.4
