<!-- @author kongweiguang -->

# 运行时与 Pi 双层循环

## 三个运行对象

| 类型 | 责任 | 生命周期边界 |
| --- | --- | --- |
| `AgentRuntime` | 冻结模型路由、工具、middleware、store、队列策略与扩展；共享执行资源 | 通常随应用启动和关闭 |
| `AgentSession` | 一个租户作用域内的会话门面，负责启动运行、历史树、审批和子任务 | 由 runtime 按 `SessionKey` 打开 |
| `AgentRun` | 一次执行的身份、状态、事件流和最终结果句柄 | 单个 prompt；支持观察与协作式取消 |

`AgentRun.events()` 返回 `EventStream<AgentEvent, AgentResult>`。事件流保留有界历史供重连，并为订阅者提供独立有界队列；慢订阅者会被移除，不会把模型生产者卡在网络客户端上。

## 内层和外层循环

```text
外层：接受 prompt ── 运行内层 ── 完成时排空 FollowUpQueue ── 下一轮 / 终止
                           │
内层：调用模型 ── 工具预检 ── 执行工具批 ── 写入工具结果 ── 再调用模型
                           ↑
                  SteeringQueue 在工具循环中注入
```

- **`SteeringQueue`**：正在运行时追加的指令，交给当前 Agent 内层循环。
- **`FollowUpQueue`**：当前运行自然结束后排队的用户消息，由外层循环开启后续运行。
- **`QueueDrainMode.ALL`** 一次取出当前队列；**`ONE_AT_A_TIME`** 每次只取最早一条，让后续消息之间保留模型响应边界。

队列职责分离，避免把面向当前工具循环的 steering 误当成新的会话轮次。

## 八条运行不变量

1. **会话内串行、会话间并行**：运行上下文显式传递，不靠 `ThreadLocal`；JDK 21 虚拟线程承载运行与工具任务。
2. **双循环与双队列分离**：内层消费工具批和 steering，外层只在自然完成时消费 follow-up。
3. **预检先于副作用**：schema、guardrail、middleware 与审批冻结在工具调用执行之前完成；并行批次仍按模型原始顺序提交结果。
4. **截断响应不执行工具**：模型以长度上限结束时，工具调用不进入执行阶段，运行向模型反馈结构化错误。
5. **取消关闭协议**：尚未执行的可见工具调用收到 aborted 结果，不留下悬空调用。
6. **大型工具输出有上限**：默认裁剪阈值为 64 KiB 和 2,000 行，并以 UTF-8 安全的头尾片段保留上下文；`prunable=false` 的输出不裁剪。
7. **会话树追加写入并做 CAS**：branch 调整 tip 指针，陈旧版本写入以冲突失败，不静默覆盖。
8. **流消费者有界且隔离**：每个订阅者拥有独立队列；慢订阅者被关闭，SSE 断线不会取消后台运行。

## 运行时配置入口

纯 Java 应用用 `Ja.agent()` 创建 runtime，通过 builder 注入 `ModelRef`、工具、middleware、扩展、store 与队列策略。Spring 应用可使用 Starter 的等价 `ja.agent.*` 属性。队列默认值为 `ONE_AT_A_TIME`，工具默认并行执行，最大模型轮数默认 16。

[模型与流式协议](/core/models-and-streaming) · [会话树与 CAS](/core/sessions-and-tree)
