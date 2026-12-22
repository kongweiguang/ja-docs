<!-- @author kongweiguang -->

# 运行时与 Pi 双层循环

用 Ja 写业务时，日常只会和三个对象打交道。搞清它们的职责和生命周期，后面的工具、审批、并发和断线重连就都顺了。

## 三个核心对象

```text
AgentRuntime  （应用级单例，随应用启动和关闭，冻结模型/工具/策略）
  └── AgentSession  （按 SessionKey(tenantId, userId, sessionId) 打开，串行执行）
        └── AgentRun  （单次 prompt 的句柄：state() / events() / result() / abort()）
```

| 对象 | 管什么事 | 常见用法 |
| --- | --- | --- |
| `AgentRuntime` | 冻结模型路由、工具、middleware、store 和共享虚拟线程资源 | 启动时建一个，停机时 `close()` |
| `AgentSession` | 隔离单个租户用户的会话历史、双队列、审批与子任务 | 按请求 `runtime.openSession(key)` |
| `AgentRun` | 代表一次已受理的执行，提供实时事件流、终态结果与协作式取消 | 观察流、等待 `result()`、按需 `abort()` |

## 什么是 Pi 双层循环？

Agent 跑一次任务时，内部有两层循环，分别管「当前这一步」和「做完之后的新要求」：

```text
外层循环：接受 prompt
           └── 跑完内层循环
                 └── 自然结束时，从 FollowUpQueue 取下一条消息继续跑（或结束）

内层循环：上下文投影 / 压缩
           └── 调用模型
                 ├── 没调用工具 ──► 本次自然结束
                 └── 调用了工具 ──► 预检（Schema / Guardrail / 审批冻结）
                                      └── 执行工具批（并行或串行）
                                            └── 检查 SteeringQueue（运行中插话）
                                                  └── 把结果喂回模型，继续下一轮
```

两个队列各司其职，不会混在一起：

- **`session.steer("先别查全表，只看最近 7 天")`**（`SteeringQueue`）：任务**正在跑**的时候追加纠偏指令，会在本批工具执行完、下一次调用模型前消费。
- **`session.followUp("总结完再帮我起草邮件")`**（`FollowUpQueue`）：等当前任务**自然结束**后，再作为下一轮输入启动。
- **队列排空模式（`QueueDrainMode`）**：`ONE_AT_A_TIME`（默认，一次只取最早一条）或 `ALL`（一次取完当前队列）。

```java
AgentSession session = runtime.openSession(key);
AgentRun run = session.prompt("分析上个月的订单退款原因");

// 运行中发现方向偏了，立刻给当前循环插话
session.steer("只统计金额大于 100 元的退款");

// 当前分析结束后再接着做的事
session.followUp("把结论整理成三行发给财务");

// 如果业务要求立即取消
// run.abort("user clicked stop");

AgentResult result = run.result().toCompletableFuture().join();
```

## 常用构建配置

```java
AgentRuntime runtime = Ja.agent()
        .model(model)
        .systemPrompt("你是一个严谨的后端助手。")
        .maxTurns(16)                                  // 单次运行最多模型轮数（默认 16）
        .shutdownTimeout(Duration.ofSeconds(5))        // 关闭时等待超时（默认 5s）
        .toolExecutionMode(ToolExecutionMode.PARALLEL) // PARALLEL / SEQUENTIAL
        .steeringMode(QueueDrainMode.ONE_AT_A_TIME)
        .followUpMode(QueueDrainMode.ONE_AT_A_TIME)
        .build();
```

## 八条运行不变量

这些是 Ja 运行时的硬约束，写扩展和上生产时可以放心依赖：

1. **会话内串行，会话间并行**：不把状态放 `ThreadLocal`，上下文在 JDK 21 虚拟线程间显式传递。
2. **双循环与双队列分离**：`steer` 进内层循环，`followUp` 等自然结束才进外层循环。
3. **预检先于副作用**：Schema、Guardrail、`beforeToolCall` 和审批冻结都在工具执行前完成；即使并行执行，结果也按模型原始顺序提交。
4. **截断响应不执行工具**：模型因长度上限（`LENGTH`）截断时，不执行工具调用，而是回传结构化错误给模型重试。
5. **取消闭合协议**：中止后未执行的可见工具调用会补上 aborted 结果，不会留下悬空调用。
6. **大输出裁剪保护**：单工具输出默认上限 64 KiB / 2,000 行，超出做 UTF-8 安全的头尾保留；`prunable = false` 的输出不裁剪。
7. **树形会话 + CAS 乐观锁**：`branch` 只移动 tip 指针，不复制历史；陈旧版本写入以冲突失败。
8. **事件流有界且隔离**：每个订阅者有独立有界队列；慢消费者被移除不卡生产者，SSE 断线不中止后台 run。

[模型与流式协议](/core/models-and-streaming) · [工具与安全守卫](/core/tools-and-guardrails) · [会话树与 CAS](/core/sessions-and-tree)
