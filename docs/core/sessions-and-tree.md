<!-- @author kongweiguang -->

# Tree Session、分支与压缩

## 租户作用域

`SessionKey(tenantId, userId, sessionId)` 是会话逻辑身份。运行时按该 key 打开会话，存储和审批边界携带租户及用户字段。不要把 `sessionId` 单独作为授权凭据。

## 追加式会话树

会话条目形成父子链接。新消息和工具结果追加节点；`branch(entryId)` 将当前 tip 移到指定既有节点，不复制历史。后续生成的内容从新 tip 延伸，因此可以保留探索分支并从旧上下文继续。

`compact()` 根据 context budget 和 compaction strategy 压缩较早上下文，同时保留最近轮次与可继续运行所需的状态。压缩是显式写入会话历史的操作，调用方应在 UI 中清楚呈现发生了上下文归纳。

## 幂等与并发控制

- `operationKey` 把一次业务提交绑定到唯一 run。相同 key 重试会返回既有运行，避免网络重试创建重复副作用。
- 新消息、key 绑定与接受的 run 记录在 store 事务中提交。
- SessionStore 通过版本和 tip 做 CAS。两个写者竞争时，陈旧写者收到 `SessionConflictException`，而不是覆盖新提交。
- 运行 claim lease 保护可恢复任务的执行所有权；JDBC 与内存/JSONL store 都遵守核心存储端口。

```java
SessionKey key = new SessionKey("tenant-acme", "user-42", "support-001");
AgentSession session = runtime.openSession(key);
AgentRun run = session.prompt(UserMessage.text("Check order 1042"), "request-7f2a");
```

将业务请求的幂等键限定在已授权的租户与会话范围内。避免跨租户复用同一 idempotency namespace。

## 何时分支，何时压缩

| 操作 | 目的 | 适合场景 |
| --- | --- | --- |
| `branch(entryId)` | 切换上下文 tip，保留原树 | 用户编辑历史问题、探索不同决策路径 |
| `compact()` | 归纳较早上下文，控制 token 消耗 | 长会话接近上下文预算 |
| 新建 `SessionKey` | 建立新的隔离上下文 | 新工单、新用户或权限边界发生变化 |

[运行时与双层循环](/core/runtime-and-loop) · [JDBC 存储结构](/integrations/jdbc-store)
