<!-- @author kongweiguang -->

# 工具、中间件与安全守卫

Tool 是 Agent 接触外部业务的唯一入口。Ja 把工具定义、执行前检查、中间件拦截和超大输出保护拆成了几个职责清楚的小接口。

## 两种写法定义工具

::: code-group

```java [@JaTool 注解式（推荐）]
import io.github.kongweiguang.ja.agent.domain.tool.JaParam;
import io.github.kongweiguang.ja.agent.domain.tool.JaTool;
import io.github.kongweiguang.ja.agent.domain.tool.ToolCallContext;
import java.math.BigDecimal;

public class OrderTools {
    @JaTool(
            name = "query_order",
            description = "按订单号查询订单状态",
            readOnly = true,
            concurrencySafe = true)
    public String queryOrder(
            @JaParam(description = "订单编号，例如 ORD-1024") String orderId,
            ToolCallContext ctx) { // 自动注入，不会出现在给模型的 JSON Schema 里
        String tenantId = ctx.sessionKey().tenantId();
        return orderService.findSummary(tenantId, orderId);
    }

    @JaTool(
            name = "refund_order",
            description = "对符合条件的订单发起退款",
            requiresApproval = true, // 执行前自动挂起等待人工审批
            concurrencySafe = false)
    public String refundOrder(
            @JaParam(description = "订单编号") String orderId,
            @JaParam(description = "退款金额（元）") BigDecimal amount) {
        return refundService.refund(orderId, amount);
    }
}

// 注册到运行时（Spring Boot / Solon 中加上 @Component 会自动扫描）
AgentRuntime runtime = Ja.agent()
        .model(model)
        .toolsFromObject(new OrderTools())
        .build();
```

```java [Tools.define 函数式（零反射）]
import io.github.kongweiguang.ja.agent.domain.tool.AgentTool;
import io.github.kongweiguang.ja.agent.domain.tool.ToolFlags;
import io.github.kongweiguang.ja.agent.domain.tool.ToolResult;
import io.github.kongweiguang.ja.agent.domain.tool.Tools;
import io.github.kongweiguang.ja.ai.domain.json.JsonObject;
import java.util.concurrent.CompletableFuture;

JsonObject schema = JsonObject.builder()
        .put("type", "object")
        .put("properties", JsonObject.builder()
                .put("orderId", JsonObject.builder().put("type", "string").build())
                .build())
        .put("required", java.util.List.of("orderId"))
        .build();

AgentTool queryTool = Tools.define(
        "query_order",
        "按订单号查询订单状态",
        schema,
        ToolFlags.builder().readOnly(true).concurrencySafe(true).build(),
        (ctx, args, cancel, updates) -> {
            String orderId = args.getString("orderId");
            String summary = orderService.findSummary(ctx.sessionKey().tenantId(), orderId);
            return CompletableFuture.completedFuture(ToolResult.text(summary));
        });
```

:::

注解方法里可以声明 `ToolCallContext`、`CancellationToken`、`ToolUpdateSink` 作为参数，框架会自动注入并从 JSON Schema 中排除。`@JaParam` **没有** `name` 属性，参数名来自编译期 `-parameters`。

## 两阶段工具批执行

当模型一次返回多个工具调用时，Ja 严格分两阶段处理：

```text
模型返回 [call1, call2, call3]
  │
  ├─ 阶段 1：按模型原始顺序逐个预检
  │           Schema 校验 ─► ToolGuardrail ─► beforeToolCall ─► 审批策略
  │           （需要审批的批次在此冻结参数并挂起，零副作用）
  │
  └─ 阶段 2：执行可放行调用
              全批 concurrencySafe 且模式为 PARALLEL ─► 虚拟线程并行执行
              否则 ─► 串行执行
              无论谁先完成，都严格按 [call1, call2, call3] 原序落盘并返回给模型
```

## 用 `ToolGuardrail` 做执行前权限控制

模型传来的参数永远当作不可信输入。`ToolGuardrail` 在工具代码真正执行之前做裁决，支持四种返回：

- `new GuardrailDecision.Allow()` —— 放行。
- `new GuardrailDecision.Deny("原因", false)` —— 拒绝，把安全提示作为工具结果交回模型（第二个参数 `true` 会同时终止本批）。
- `new GuardrailDecision.Transform(updatedArgs)` —— 改写参数，改写后**重新进 Schema 校验**。
- `new GuardrailDecision.Ask("原因")` —— 动态触发 HITL 人工审批挂起。

```java
import io.github.kongweiguang.ja.agent.domain.middleware.GuardrailDecision;
import io.github.kongweiguang.ja.agent.domain.middleware.ToolGuardrail;
import java.math.BigDecimal;

ToolGuardrail refundGuard = (ctx, tool, args) -> {
    if (!"refund_order".equals(tool.definition().name())) {
        return new GuardrailDecision.Allow();
    }
    BigDecimal amount = new BigDecimal(args.get("amount").toString());
    if (amount.compareTo(new BigDecimal("10000")) > 0) {
        return new GuardrailDecision.Deny("单笔退款超过 10000 元，不支持通过助手发起", false);
    }
    if (amount.compareTo(new BigDecimal("100")) > 0) {
        return new GuardrailDecision.Ask("退款金额超过 100 元，需要主管审批");
    }
    return new GuardrailDecision.Allow();
};
```

## 用 `AgentMiddleware` 拦截五个阶段

`AgentMiddleware` 是按 `order()` 从小到大排列的责任链，只重写需要的方法即可：

```java
import io.github.kongweiguang.ja.agent.domain.middleware.AgentMiddleware;
import io.github.kongweiguang.ja.agent.domain.run.RunContext;
import io.github.kongweiguang.ja.agent.domain.tool.AgentTool;
import io.github.kongweiguang.ja.agent.domain.tool.ToolCallContext;
import io.github.kongweiguang.ja.agent.domain.tool.ToolResult;
import io.github.kongweiguang.ja.ai.domain.json.JsonObject;
import io.github.kongweiguang.ja.ai.domain.model.CompletionRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class AuditMiddleware implements AgentMiddleware {
    private static final Logger log = LoggerFactory.getLogger(AuditMiddleware.class);

    @Override
    public int order() {
        return 100;
    }

    @Override
    public CompletionRequest prepareRequest(RunContext ctx, CompletionRequest request) {
        return CompletionRequest.Builder.from(request)
                .temperature(0.2)
                .build();
    }

    @Override
    public ToolResult afterToolCall(
            ToolCallContext ctx, AgentTool tool, JsonObject args, ToolResult result) {
        log.info("tool={} error={} durationMs={}",
                tool.definition().name(), result.isError(), result.duration().toMillis());
        return result;
    }
}
```

此外还提供 `transformContext`（裁剪/改写发送给模型的历史）、`afterTurn`（一轮结束后决定是否继续）和 `observeRun`（挂入运行级事件订阅者）。

## 大输出保护

单个工具如果一次性返回几百 KB 日志，很快就会塞满上下文。默认 `DefaultToolOutputProjector` 会在 **64 KiB / 2,000 行**处按 UTF-8 字符边界安全裁剪，保留**开头 + 结尾**并附上截断提示。只有明确需要全文的工具才设置 `prunable = false`。

[HITL 人工审批](/core/hitl-approval) · [MCP 远程工具](/integrations/mcp)
