<!-- @author kongweiguang -->

# 工具、中间件与安全守卫

工具（Tool）是 Agent 与业务系统交互的手脚，守卫（`ToolGuardrail`）决定某次调用能不能放行、需不需要审批或改写参数，中间件（`AgentMiddleware`）则让你在不修改核心引擎的前提下，沿执行链路的 5 个关键点位介入上下文、工具与轮次控制。

## 1. 定义与注册工具的三种方式

Ja 同时支持**注解反射式（`@JaTool`）**、**编程零反射式（`Tools.define`）**和**完整 SPI（实现 `AgentTool`）**。

::: code-group

```java [@JaTool 注解式（最常用）]
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.agent.tool.JaTool;
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import io.github.kongweiguang.ja.agent.tool.ToolUpdateSink;
import io.github.kongweiguang.ja.ai.stream.CancellationToken;
import java.math.BigDecimal;

public class OrderTools {

    @JaTool(
            name = "query_order",
            description = "按订单号查询当前状态",
            readOnly = true,
            concurrencySafe = true,
            replayPolicy = ReplayPolicy.SAFE)
    public String queryOrder(
            @JaParam(description = "订单编号，例如 ORD-1024") String orderId,
            ToolCallContext ctx,             // 框架自动注入，不进入 JSON Schema
            CancellationToken cancellation,  // 框架自动注入，用于长耗时中断检查
            ToolUpdateSink updates) {        // 框架自动注入，用于推送中间进度
        updates.emitText("正在查询订单 " + orderId + " ...");
        cancellation.throwIfCancelled();
        return "tenant=" + ctx.sessionKey().tenantId() + ", order=" + orderId + ", status=PAID";
    }

    @JaTool(
            name = "refund_order",
            description = "对已支付订单发起退款",
            readOnly = false,
            concurrencySafe = false,
            requiresApproval = true,
            replayPolicy = ReplayPolicy.NEVER)
    public String refundOrder(
            @JaParam(description = "订单编号") String orderId,
            @JaParam(description = "退款金额（元）") BigDecimal amount,
            @JaParam(description = "退款原因", required = false) String reason) {
        return "refunded " + orderId + " amount=" + amount;
    }
}
```

```java [Tools.define 编程式（零反射）]
import io.github.kongweiguang.ja.agent.tool.AgentTool;
import io.github.kongweiguang.ja.agent.tool.ReplayPolicy;
import io.github.kongweiguang.ja.agent.tool.ToolFlags;
import io.github.kongweiguang.ja.agent.tool.ToolResult;
import io.github.kongweiguang.ja.agent.tool.Tools;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import java.util.concurrent.CompletableFuture;

AgentTool pingTool = Tools.define(
        "ping",
        "检查下游服务健康状态",
        JsonObject.builder()
                .put("type", "object")
                .put("additionalProperties", false)
                .build(),
        ToolFlags.builder()
                .readOnly(true)
                .concurrencySafe(true)
                .replayPolicy(ReplayPolicy.SAFE)
                .build(),
        (ctx, args, cancel, updates) ->
                CompletableFuture.completedFuture(ToolResult.text("pong")));
```

```java [实现 AgentTool SPI（完全掌控）]
import io.github.kongweiguang.ja.agent.tool.AgentTool;
import io.github.kongweiguang.ja.agent.tool.ToolCallContext;
import io.github.kongweiguang.ja.agent.tool.ToolFlags;
import io.github.kongweiguang.ja.agent.tool.ToolResult;
import io.github.kongweiguang.ja.agent.tool.ToolUpdateSink;
import io.github.kongweiguang.ja.ai.json.JsonObject;
import io.github.kongweiguang.ja.ai.model.ToolDefinition;
import io.github.kongweiguang.ja.ai.stream.CancellationToken;
import java.util.concurrent.CompletionStage;

public final class CustomSandboxTool implements AgentTool {
    @Override
    public ToolDefinition definition() { /* 返回名称、描述与 Draft 2020-12 Schema */ ... }

    @Override
    public ToolFlags flags() { /* 返回只读、并发、审批、重放等声明 */ ... }

    @Override
    public String environmentFingerprint() {
        // 纳入工具指纹：审批挂起期间若环境策略（目录/禁网/镜像）漂移，恢复时自动拒绝执行
        return "policy-sha256-v1";
    }

    @Override
    public CompletionStage<ToolResult> execute(
            ToolCallContext context,
            JsonObject arguments,
            CancellationToken cancellation,
            ToolUpdateSink updates) {
        ...
    }
}
```

:::

### `@JaTool` 与 `ToolFlags` 全部属性说明

| 属性 | 类型 | 默认值 | 含义与运行时效果 |
| --- | --- | --- | --- |
| `name` | `String` | 方法名 | 暴露给模型的工具名 |
| `description` | `String` | `""` | 工具说明（影响模型调用准确率） |
| `readOnly` | `boolean` | `false` | 声明是否只读、无业务副作用 |
| `concurrencySafe` | `boolean` | `true` | 是否可与同批其他工具在虚拟线程上并行执行 |
| `evictable` | `boolean` | `true` | 大结果裁剪或卸载时是否允许被处理 |
| `prunable` | `boolean` | `true` | Tier-1 压缩（`ObservationPruner`）与大输出裁剪是否允许缩略其内容；设为 `false` 可保护关键上下文（如 `read_skill` / `read_file`） |
| `requiresApproval` | `boolean` | `false` | 强制要求人工审批（且不能被守卫的 `AskInput` 绕过） |
| `returnDirect` | `boolean` | `false` | 工具成功返回后直接作为最终回复结束本轮，不再二次调用模型 |
| `replayPolicy` | `ReplayPolicy` | `NEVER` | 崩溃恢复时的重放策略：`SAFE`（幂等只读可自动重放）或 `NEVER`（写操作绝不自动重放，状态未明时转 `OUTCOME_UNKNOWN`） |

### `@JaTool` 自动注入参数（不会进入模型 Schema）

在 `@JaTool` 方法签名中，以下 3 种类型的参数会被框架自动识别并注入，**不需要也不能**加 `@JaParam`：

| 参数类型 | 注入内容 |
| --- | --- |
| `ToolCallContext` | 包含 `sessionKey()`（租户/用户/会话 ID）、`runId()`、`toolCallId()`、`turnIndex()`、`executionKey()` 等上下文 |
| `CancellationToken` | 当前运行的协作取消令牌，长耗时工具应周期性检查 `isCancelled()` 或注册回调 |
| `ToolUpdateSink` | 向前端实时发射 `AgentEvent.ToolExecutionUpdate` 增量进度（不落库） |

::: warning 切记开启 `-parameters`
`@JaParam` **没有 `name` 属性**，仅包含 `description` 与 `required`（默认 `true`）。参数名直接来自 Java 编译产物，务必在 Maven / Gradle 中开启 `-parameters`。支持基本类型、包装类型、`String`、`BigDecimal`、`Enum`、集合、嵌套 Record/POJO，并可用 `@JaParam` 标注 Record 组件或字段。
:::

## 2. 两段式工具批与执行顺序

模型单轮响应可能一次请求多个工具调用（例如同时查 3 笔订单）。Ja 采用严格的**两段式持久化工具批**：

```text
模型返回 [toolCall_0, toolCall_1, toolCall_2]
        │
        ▼  Phase 3: PREPARE_TOOLS（按模型原始顺序逐一检查）
        ├─ 1. 检查工具是否在当前 TurnPlan / Profile 白名单内
        ├─ 2. 使用 NetworkNT 1.5.9 按 Draft 2020-12 JSON Schema 校验参数
        ├─ 3. 按注册顺序执行所有 ToolGuardrail
        ├─ 4. 按 order() 升序执行所有 AgentMiddleware.beforeToolCall(...)
        ├─ 5. 校验强制审批（@JaTool.requiresApproval / ApprovalPolicy.requiredTools）
        ├─ 6. 计算 toolFingerprint（含 definition + flags + environmentFingerprint()）
        └─ 7. 原子提交 RunCommit.PrepareToolBatch（所有 ToolIntent + 可选 SuspensionBatch）
        │
        ▼  Phase 4: EXECUTE_TOOLS
        ├─ 若本批需要挂起 → 状态转 SUSPENDED 并释放租约
        └─ 若全部放行：
             ├─ 校验 ExecutionFence（失租约抛 IntentFenceLostException 硬阻断副作用）
             ├─ 全批 concurrencySafe 且模式为 PARALLEL → 虚拟线程并行执行（受最大并发控制）
             ├─ 否则 → 按原序串行执行
             ├─ afterToolCall(...) 中间件后处理
             ├─ DefaultToolOutputProjector 大输出头尾裁剪保护
             └─ 严格按 [toolCall_0, toolCall_1, toolCall_2] 原始顺序落盘 ToolResultMessage
```

## 3. 安全守卫（`ToolGuardrail`）

`ToolGuardrail` 是函数式接口，在每次工具执行前的 `PREPARE_TOOLS` 阶段被评估，返回 5 种类型安全的 `GuardrailDecision`：

| `GuardrailDecision` 变体 | 构造签名 | 运行时效果 |
| --- | --- | --- |
| `Allow` | `new GuardrailDecision.Allow()` | 放行，继续下一个守卫/中间件 |
| `Deny` | `new GuardrailDecision.Deny(String reason)` | 拒绝执行，将结构化拒绝原因作为 `ToolResult.error(reason)` 交回模型 |
| `Transform` | `new GuardrailDecision.Transform(JsonObject arguments)` | 改写工具参数（例如强制注入租户过滤条件或限制分页上限），改写后的参数将重新校验并传入后续守卫 |
| `AskApproval` | `new GuardrailDecision.AskApproval(String reason, JsonObject argumentSummary)` | 挂起运行并向人工发起审批请求（`argumentSummary` 可传脱敏摘要） |
| `AskInput` | `new GuardrailDecision.AskInput(String title, String description, JsonObject schema)` | 挂起运行并向用户弹出结构化表单收集缺失信息（**不能绕过强制审批工具**） |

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
        return new GuardrailDecision.Deny("单笔自动退款金额不能超过 10,000 元，请走线下工单");
    }
    if (amount.compareTo(new BigDecimal("500")) > 0) {
        JsonObject summary = JsonObject.builder()
                .put("orderId", args.getString("orderId").orElse(""))
                .put("amount", amount)
                .put("tenantId", ctx.sessionKey().tenantId())
                .build();
        return new GuardrailDecision.AskApproval("退款金额超过 500 元，需要财务复核", summary);
    }
    return new GuardrailDecision.Allow();
};
```

## 4. 中间件（`AgentMiddleware`）与 `ContextContributor`

### 5 大生命周期拦截点

`AgentMiddleware` 提供 5 个默认空实现钩子，多个中间件按 `order()` **升序**（数值小的先执行，相同值按注册顺序）运行：

| 钩子方法 | 执行阶段与顺序 | 典型用途 |
| --- | --- | --- |
| `observeRun(RunKey)` | `RunStarted` 触发前订阅 | 指标采集、日志追踪、审计流水（如 `ObservabilityMiddleware`） |
| `transformContext(TurnContext, List<Message>)` | `PREPARE_TURN` 组装消息后、发给模型前 | 请求级脱敏、临时过滤、重写历史视图（**不改变持久化会话树**） |
| `beforeToolCall(ToolCallContext, AgentTool, JsonObject)` | `PREPARE_TOOLS` 中，所有 `ToolGuardrail` 之后 | 工具调用前拦截、审批升级或参数规范化 |
| `afterToolCall(ToolCallContext, AgentTool, JsonObject, ToolResult)` | `EXECUTE_TOOLS` 中，工具返回后、`ToolOutputProjector` 之前 | 结果清洗、结构化审计记录、补充自定义元数据 |
| `afterTurn(TurnContext)` | `FINALIZE_TURN` 轮次结束时 | 返回 `Optional<TurnDecision>` 控制是否继续或提前收口 |

::: tip 为什么 Ja 1.0 移除了 `beforeModelCall`？
在 Ja 1.0 中，影响模型调用的职责被清晰拆分为两个更专注的 SPI：
- **改模型、工具白名单、缓存策略或轮次指令** → 使用 `TurnPlanner`；
- **按当前租户/会话动态注入本轮最新业务事实** → 使用 `ContextContributor`。
:::

### `ContextContributor` 动态上下文注入

当你的 Agent 需要在每一轮推理前读取**实时变化的业务状态**（例如当前工单状态、用户套餐配额、该租户可见的 Skills 目录），注册 `ContextContributor` 即可。它的产出仅注入当轮模型输入，不污染持久化对话历史：

```java
import io.github.kongweiguang.ja.agent.middleware.ContextContribution;
import io.github.kongweiguang.ja.agent.middleware.ContextContributor;
import java.util.List;
import java.util.concurrent.CompletableFuture;

ContextContributor quotaContributor = (turnCtx, cancel) -> {
    String tenantId = turnCtx.sessionKey().tenantId();
    String quotaInfo = "当前租户 " + tenantId + " 今日剩余退款额度：2,500 元。";
    return CompletableFuture.completedFuture(List.of(
            new ContextContribution("billing.quota", quotaInfo, 50, 512, "turn")));
};
```

## 5. 大输出头尾裁剪保护（`ToolOutputProjector`）

业务工具（如查日志、读大文件、执行命令）经常意外返回几百 KB 文本，极易瞬间撑爆模型上下文。Ja 在工具返回并经过 `afterToolCall` 后，默认由 **`DefaultToolOutputProjector`** 执行保护：

- **默认上限**：`64 KiB`（`65,536` 字节）且最多 `2,000` 行；
- **裁剪算法**：UTF-8 安全的 **Head + Tail 保留**（同时保留开头摘要与末尾最新日志/报错栈），中间插入明确省略提示；
- **尊重 `prunable = false`**：被标记为不可裁剪的关键工具（例如 `read_skill` 或关键配置读取）可按策略保留完整内容；
- **自定义上限**：通过 `.toolOutputProjector(new DefaultToolOutputProjector(32 * 1024, 500))` 调整，或实现 `ToolOutputProjector` 接口将超大内容落盘后仅返回预览与指针。
