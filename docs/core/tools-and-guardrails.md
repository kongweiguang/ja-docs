<!-- @author kongweiguang -->

# 工具体系、中间件与安全守卫

## 工具注册

核心工具抽象是 `AgentTool`。纯 Java 代码可以显式注册工具；`Tools.fromObject` 反射公开方法；Spring Starter 还会扫描 bean 上带 `@JaTool` 的方法。注解的 `name`、`description`、`readOnly` 等声明构成模型可见的工具元数据。

参数类型生成 JSON Schema；进入执行边界后再次按工具定义校验和绑定。Ja 使用 NetworkNT JSON Schema Validator，按 Draft 2020-12 语义验证结构化 schema。将工具参数看作不可信输入：应用层仍需做领域约束、授权和数据库事务校验。

## 两阶段工具批

```text
模型返回一批调用
  → 预检：调用身份、schema、ToolGuardrail、before middleware、审批策略
  → 冻结需审批的参数；未审批调用不产生副作用
  → 对可执行调用并行或串行执行
  → 按模型原始调用顺序持久化并返回结果
```

`ToolExecutionMode` 支持并行与串行策略。并行只改变实际执行时间，不改变结果关联的 tool call id 和提交顺序。

## Guardrail 与 middleware

- `ToolGuardrail.evaluate(ToolCallContext, AgentTool, JsonObject)` 在工具真正运行前返回 allow、deny 或 transform 决策；用于租户授权、金额阈值与参数规范化。
- `AgentMiddleware` 通过 `order()` 形成有序链；适合在模型请求或工具边界添加可组合策略。
- HITL approval 进一步冻结批次和参数，供授权人决策后恢复。

Guardrail 应默认拒绝无法解析的租户身份与缺少必要字段的参数。工具本身也应验证业务不变量，不能把权限安全寄托在模型提示或 schema 上。

## 大输出裁剪

默认 projector 将单个工具输出限制在 64 KiB 和 2,000 行，以 UTF-8 安全的头部与尾部保留策略裁剪过大的文本。裁剪元信息随结果保留；声明 `prunable=false` 的工具输出不裁剪。工具应返回有界摘要或分页标识，避免把完整数据库 dump 交给模型。

## 示例

```java
@Component
public class RefundTools {
    @JaTool(name = "refund_order", description = "Refund an eligible order")
    public RefundReceipt refund(String orderId, BigDecimal amount) {
        // 服务层仍需校验租户、订单状态、金额上限并执行事务。
        return refundService.refund(orderId, amount);
    }
}
```

反射工具入口不替代业务服务校验。写操作应加审批要求或在 guardrail 中执行授权前置检查。

[HITL 审批](/core/hitl-approval) · [Spring Boot 工具扫描](/guide/spring-boot)
