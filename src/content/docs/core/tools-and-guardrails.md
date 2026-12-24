---
title: 工具、中间件与安全守卫
description: 掌握 @JaTool / Tools.define / AgentTool、密封 ToolOrigin、ToolGuardrail、AgentMiddleware、ContextContributor 与大输出头尾裁剪保护。
---

<!-- @author kongweiguang -->

工具（Tool）是 Agent 与业务系统交互的手脚，守卫（`ToolGuardrail`）决定某次调用能不能放行、需不需要审批或改写参数，中间件（`AgentMiddleware`）则让你沿执行链路的 5 个关键点位介入上下文、工具与轮次控制。

## 1. 定义工具与识别 `ToolOrigin`

Ja 同时支持**注解反射式（`@JaTool`）**、**编程零反射式（`Tools.define`）**和**完整 SPI（实现 `AgentTool`）**。

:::tip[不要用工具名前缀猜来源：使用 `ToolOrigin`]
Ja 1.0 为每个工具提供强类型密封接口 **`ToolOrigin`**（通过 `AgentTool.origin()` 获取）：
- `ToolOrigin.Local`：宿主 JVM 内的 `@JaTool` 或 `Tools.define` 本地工具；
- `ToolOrigin.Extension`：由 `AgentExtension`（如 Skills、Workspace）注册的扩展工具；
- `ToolOrigin.Mcp`：由 `McpExtension` 桥接的远端 MCP 工具。
:::

```java
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import io.github.kongweiguang.ja.agent.tool.ToolFlags;
import io.github.kongweiguang.ja.agent.tool.ToolResult;
import io.github.kongweiguang.ja.agent.tool.ToolUpdateSink;
import io.github.kongweiguang.ja.agent.tool.Tools;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import io.github.kongweiguang.ja.ai.stream.CancellationToken;
import java.math.BigDecimal;
import java.util.concurrent.CompletableFuture;

public class OrderTools {
    @JaTool(
            name = "query_order",
            description = "按订单号查询当前状态",
            readOnly = true,
            concurrencySafe = true,
            replayPolicy = ReplayPolicy.SAFE)
    public String queryOrder(
            @JaParam(description = "订单编号，例如 ORD-1024") String orderId,
            ToolCallContext ctx,
            CancellationToken cancellation,
            ToolUpdateSink updates) {
        updates.emitText("正在查询订单 " + orderId + " ...");
        cancellation.throwIfCancelled();
        return "tenant=" + ctx.sessionKey().tenantId() + ", order=" + orderId + ", status=PAID";
    }

    @JaTool(
            name = "refund_order",
            description = "对已支付订单发起退款",
            requiresApproval = true,
            replayPolicy = ReplayPolicy.NEVER)
    public String refundOrder(
            @JaParam(description = "订单编号") String orderId,
            @JaParam(description = "退款金额（元）") BigDecimal amount) {
        return "refunded " + orderId + " amount=" + amount;
    }
}

// 编程式工具（零反射）：
var pingTool = Tools.define(
        "ping",
        "检查下游服务健康状态",
        JsonObject.builder().put("type", "object").put("additionalProperties", false).build(),
        ToolFlags.builder().readOnly(true).concurrencySafe(true).replayPolicy(ReplayPolicy.SAFE).build(),
        (ctx, args, cancel, updates) -> CompletableFuture.completedFuture(ToolResult.text("pong")));
```

### `@JaTool` 与 `ToolFlags` 关键属性

| 属性 | 默认值 | 运行时效果 |
| --- | --- | --- |
| `name` / `description` | 方法名 / `""` | 暴露给模型的名称与说明 |
| `readOnly` | `false` | 声明是否只读、无业务副作用 |
| `concurrencySafe` | `true` | 是否可与同批其他工具在虚拟线程并行执行 |
| `evictable` / `prunable` | `true` / `true` | 设为 `prunable = false` 可保护关键上下文不被 Tier-1 裁剪 |
| `requiresApproval` | `false` | 强制人工审批（不可被守卫 `AskInput` 绕过） |
| `returnDirect` | `false` | 成功后直接作为最终回复结束本轮 |
| `replayPolicy` | `NEVER` | `SAFE`（崩溃可安全重放）或 `NEVER`（状态未明时转 `OUTCOME_UNKNOWN`） |

自动注入参数（**不进入模型 JSON Schema**）：`ToolCallContext`、`CancellationToken`、`ToolUpdateSink`。

:::caution[切记开启 `-parameters`]
`@JaParam` **没有 `name` 属性**，仅含 `description` 与 `required`（默认 `true`）。参数名直接读取编译产物。
:::

## 2. 安全守卫（`ToolGuardrail`）

`ToolGuardrail` 在 `PREPARE_TOOLS` 阶段执行，返回 5 种密封 **`GuardrailDecision`**：

| 变体 | 构造签名 | 效果 |
| --- | --- | --- |
| `Allow` | `new GuardrailDecision.Allow()` | 放行 |
| `Deny` | `new GuardrailDecision.Deny(String reason)` | 拒绝并将原因回传给模型 |
| `Transform` | `new GuardrailDecision.Transform(JsonObject arguments)` | 改写参数后重新校验 |
| `AskApproval` | `new GuardrailDecision.AskApproval(String reason, JsonObject argumentSummary)` | 挂起等待人工审批 |
| `AskInput` | `new GuardrailDecision.AskInput(String title, String description, JsonObject schema)` | 挂起弹出表单收集信息（不能绕过强制审批） |

```java
import io.github.kongweiguang.ja.agent.middleware.GuardrailDecision;
import io.github.kongweiguang.ja.agent.middleware.ToolGuardrail;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import java.math.BigDecimal;

ToolGuardrail refundGuardrail = (ctx, tool, args) -> {
    if (!"refund_order".equals(tool.definition().name())) {
        return new GuardrailDecision.Allow();
    }
    BigDecimal amount = args.getNumber("amount")
            .map(n -> new BigDecimal(n.toString()))
            .orElse(BigDecimal.ZERO);
    if (amount.compareTo(new BigDecimal("10000")) > 0) {
        return new GuardrailDecision.Deny("单笔自动退款金额不能超过 10,000 元");
    }
    if (amount.compareTo(new BigDecimal("500")) > 0) {
        return new GuardrailDecision.AskApproval("退款超过 500 元需人工复核", JsonObject.empty());
    }
    return new GuardrailDecision.Allow();
};
```

## 3. 中间件（`AgentMiddleware`）与 `ContextContributor`

| 钩子方法 | 执行阶段 | 典型用途 |
| --- | --- | --- |
| `observeRun(RunKey)` | `RunStarted` 触发前 | 指标采集、追踪、审计 |
| `transformContext(TurnContext, List<Message>)` | `PREPARE_TURN` | 请求级脱敏/过滤（不改库） |
| `beforeToolCall(ToolCallContext, AgentTool, JsonObject)` | `PREPARE_TOOLS`（守卫之后） | 工具拦截、参数规范化 |
| `afterToolCall(ToolCallContext, AgentTool, JsonObject, ToolResult)` | `EXECUTE_TOOLS`（裁剪之前） | 结果清洗、审计元数据 |
| `afterTurn(TurnContext)` | `FINALIZE_TURN` | 返回 `Optional<TurnDecision>` 控制继续或收口 |

动态每轮业务事实注入使用 `ContextContributor`；改模型、工具白名单或缓存策略使用 `TurnPlanner`。

## 4. 大输出头尾裁剪保护

`DefaultToolOutputProjector` 默认将单工具输出限制在 **64 KiB / 2,000 行**，超限时执行 UTF-8 安全的 `head + tail` 保留，并尊重 `prunable = false`。
