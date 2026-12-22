<!-- @author kongweiguang -->

# Tree Session、分支与压缩

多用户场景下，会话管理最怕两件事：一是把 A 用户的数据串到 B 用户手里，二是并发写把历史覆盖掉。Ja 用 `SessionKey`、只追加的树形会话（Tree Session）和 CAS 乐观锁解决这两个问题。

## 多租户身份：`SessionKey`

所有存储表、缓存、审批与附件都按 `SessionKey(tenantId, userId, sessionId)` 分区。服务端先鉴权，再构造这个 key：

```java
SessionKey key = new SessionKey("tenant-acme", "user-42", "ticket-001");
AgentSession session = runtime.openSession(key);
```

不要直接把客户端传来的 `sessionId` 当作授权凭据。

## 幂等提交（`operationKey`）

用户在弱网下连点两次「发送」，或者网关超时自动重试时，传入同一个 `operationKey` 就能拿到之前的 `AgentRun`，不会重复执行工具产生副作用：

```java
AgentRun run = session.prompt(
        UserMessage.text("帮我取消订单 ORD-1024"),
        "req-cancel-ord-1024-v1");
```

首条消息、幂等绑定和运行记录会在存储事务里原子提交。

## 树形会话与无拷贝分支

Ja 的会话历史是一棵**只追加的树**。每个节点有自己的 `entryId` 和父节点指向；`branch(entryId)` 只是把当前 `tip` 指针挪回老节点，**不复制历史，也不删除原来的分支**：

```text
e1 (用户: 方案怎么选？)
 └── e2 (助手: 可以用 A 或 B)
      ├── e3 (用户: 聊聊方案 A) ── e4 (助手: 方案 A 成本低...)   [旧分支仍保留]
      └── e5 (用户: 聊聊方案 B) ── e6 (助手: 方案 B 吞吐高...)   ◄── 当前 tip
```

```java
// 查看历史节点
SessionTree tree = session.tree();
String oldEntryId = tree.activePath().get(1).id();

// 回到 e2 另开一条分支继续问
session.branch(oldEntryId);
AgentResult alt = session.prompt("那如果换成方案 B 呢？")
        .result().toCompletableFuture().join();
```

## 上下文压缩（`compact()`）

对话太长快碰到模型窗口上限时，Ja 会自动按 `ContextBudget` 压缩较早的轮次（保留最近几轮原话），也可以在代码里手动触发：

```java
Optional<CompactionPayload> compacted = session.compact();
compacted.ifPresent(c -> System.out.println("压缩摘要：" + c.summary()));
```

## 并发冲突处理（CAS）

写入时 `SessionStore` 会同时校验 `expectedVersion` 和 `expectedTipEntryId`。如果另一个请求先一步推进了会话，当前写入会抛出 `SessionConflictException`（错误码 `A0409`），绝不静默覆盖。遇到该异常时重新读取 `session.snapshot()` 并让用户确认或重试即可。

| 你想做什么 | 调用 |
| --- | --- |
| 回到某条历史消息重新提问，保留原分支 | `session.branch(entryId)` |
| 长对话节省 token，归纳早期内容 | `session.compact()` |
| 开启全新工单或权限边界变化 | `runtime.openSession(new SessionKey(...))` |
| 防止网络重试重复建任务 | `session.prompt(msg, operationKey)` |

[JDBC 持久化](/integrations/jdbc-store) · [运行时与双层循环](/core/runtime-and-loop)
