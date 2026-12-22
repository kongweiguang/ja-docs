<!-- @author kongweiguang -->

# HITL 人工审批挂起与恢复

退款、发邮件、改生产配置这类动作，不能让模型想调就调。Ja 内置了可持久化的 HITL（Human-in-the-Loop）审批机制：**在工具真正执行前冻结参数并挂起运行，等人工批准或拒绝后再无缝恢复同一个 `AgentRun`。**

## 状态流转

```text
用户提问 ──► 模型请求调用敏感工具
               └── 预检通过（Schema / Guardrail / beforeToolCall）
                     └── 触发审批（@JaTool(requiresApproval=true) 或 GuardrailDecision.Ask）
                           └── 冻结参数与上下文，落盘审批批，进入 WAITING_APPROVAL（零副作用）
                                 ├── 人工批准 (APPROVE) ──► 恢复同一 run，执行工具并继续推理
                                 ├── 人工拒绝 (DENY)    ──► 恢复同一 run，将拒绝原因反馈给模型
                                 └── 超时过期 (EXPIRED) ──► 禁止继续执行
```

## 完整示例

有两种方式让工具进入审批：在方法上标 `@JaTool(requiresApproval = true)`，或者在 `ToolGuardrail` 里根据参数动态返回 `new GuardrailDecision.Ask("原因")`（例如金额超过 100 元才审批）。

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.application.AgentSession;
import io.github.kongweiguang.ja.agent.domain.approval.ApprovalBatchView;
import io.github.kongweiguang.ja.agent.domain.approval.ApprovalDecision;
import io.github.kongweiguang.ja.agent.domain.approval.ApprovalPolicy;
import io.github.kongweiguang.ja.agent.domain.approval.ApprovalSubmission;
import io.github.kongweiguang.ja.agent.domain.approval.ApprovalView;
import io.github.kongweiguang.ja.agent.domain.run.AgentRun;
import io.github.kongweiguang.ja.agent.domain.tool.JaParam;
import io.github.kongweiguang.ja.agent.domain.tool.JaTool;
import java.math.BigDecimal;

public class RefundTools {
    @JaTool(
            name = "refund_order",
            description = "为指定订单发起退款",
            requiresApproval = true)
    public String refundOrder(
            @JaParam(description = "订单编号") String orderId,
            @JaParam(description = "退款金额（元）") BigDecimal amount) {
        return "已退款 " + orderId + "：" + amount + " 元";
    }
}

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .toolsFromObject(new RefundTools())
        .approvalPolicy(ApprovalPolicy.defaults()) // 默认 24 小时过期，policyRevision = "v1"
        .build()) {
    AgentSession session = runtime.openSession(key);

    // 1. 发起对话：触发退款工具时会在此挂起，工具代码还不会执行
    AgentRun run = session.prompt("订单 ORD-1024 商品破损，帮我退款 128 元。");
    run.result().toCompletableFuture().join();

    // 2. 查询待审批批次，渲染给管理员审核
    session.pendingApprovals().ifPresent((ApprovalBatchView batch) -> {
        for (ApprovalView view : batch.approvals()) {
            System.out.println("待审批工具：" + view.request().toolName());
            System.out.println("审批原因：" + view.request().reason());
            System.out.println("参数摘要：" + view.request().argumentSummary());

            // 3. 管理员确认后提交决定（APPROVE 或 DENY），恢复同一个 run
            ApprovalSubmission submission = new ApprovalSubmission(
                    view.request().approvalId(),
                    batch.expectedSessionVersion(),
                    ApprovalDecision.APPROVE,
                    "财务已核对破损照片");
            AgentRun resumed = session.resume(submission, "operator-alice");
            System.out.println(resumed.result().toCompletableFuture().join().finalMessage().text());
        }
    });
}
```

::: warning 安全提醒
`batch.approvals()` 中的参数摘要会按严格白名单脱敏展示。前端提交审批决定时只应传 `approvalId`、`decision` 和 `reason`，**不要**让客户端回传并替换服务端已冻结的工具参数。
:::

## 过期、并发认领与策略版本

- 每个审批请求自带 `expiresAt`；过期批次无法再被批准执行。可定期调用 `session.expireApprovals(Instant.now())` 或交给 runtime 的过期调度器处理。
- 提交决定时携带 `expectedSessionVersion`，存储层通过乐观锁和 lease 保证两个人同时点「批准」时只有一次生效。
- 如果修改了哪些工具需要审批或参数含义，请同步提升 `ApprovalPolicy` 的 `policyRevision`（例如 `"v1"` → `"v2"`），防止用新策略误解释旧的冻结批次。

[工具与安全守卫](/core/tools-and-guardrails) · [JDBC 审批表](/integrations/jdbc-store)
