<!-- @author kongweiguang -->

# HITL 人工审批挂起与恢复

Ja 的 HITL 机制在工具调用前执行预检，并将需要审批的调用冻结为一个 approval batch。等待期间 AgentRun 挂起，工具代码不运行；审批决定通过后，原运行从已冻结的 continuation 恢复。

## 执行阶段

1. 工具调用通过 JSON Schema、`ToolGuardrail` 和 `beforeToolCall` middleware。
2. approval policy 判定调用是否需要人工决策。
3. Ja 投影安全参数摘要、冻结原始参数与 continuation，并持久化批次。
4. 运行释放当前执行槽并进入等待状态；此时没有待审批工具副作用。
5. operator 提交该批次的决定。Ja 认领并校验批次版本、policy revision 和会话 CAS，再恢复同一个 run。
6. 仅获批准的调用进入工具执行；拒绝决定以工具结果反馈给模型。

## 核心类型与接口

- `ApprovalPolicy`：请求时限、参数投影器和 `policyRevision`；`ApprovalPolicy.defaults()` 使用 24 小时与 `v1`。
- `ApprovalBatchView` / `ApprovalSubmission`：呈现待处理批次并携带决定。
- `session.pendingApprovals()`：查找待处理批次。
- `session.resume(submission, operatorId)`：提交人工决定并取得恢复后的 `AgentRun`。
- JDBC `ApprovalStore`：持久化冻结批次、逐工具请求、决定和认领租约。

```java
var run = session.prompt("Refund order ORD-1024 for 128.00");
run.result().toCompletableFuture().join();

session.pendingApprovals().ifPresent(batch -> {
    // 从 batch.requests() 生成审核界面，并按批次要求构造 ApprovalSubmission。
    ApprovalSubmission submission = collectDecision(batch);
    AgentRun resumed = session.resume(submission, "operator-alice");
    resumed.result().toCompletableFuture().join();
});
```

`collectDecision` 代表应用自己的 UI / API 输入适配器，需校验操作者权限后再建立 submission。不要接受客户端提供的冻结参数来替换服务端批次内容。

## 过期和并发认领

每个审批请求有 `expiresAt`。runtime 定期扫描过期记录；过期批次不能再继续执行。恢复时 store 对批次执行版本与 lease 认领，重复提交、并发 operator 和过期请求都通过持久化状态做幂等判定。

::: warning 审批策略版本
调整哪些工具需要审批或参数解释方式时更新 `policyRevision`。已冻结批次会检查持久化 revision，防止用新策略误解释旧授权。
:::

[工具预检和 Guardrail](/core/tools-and-guardrails) · [JDBC 审批表](/integrations/jdbc-store)
