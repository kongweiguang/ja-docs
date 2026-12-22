<!-- @author kongweiguang -->

# 强类型结构化输出

在后端工作流、工单分类、风控审核或自动化数据提取场景中，我们不希望用脆弱的正则从一段自然语言里“抠 JSON”，而是希望 Agent 在完成必要的工具调用推理后，直接产出一个**经过 JSON Schema 严格校验并解码为 Java Record / POJO 的强类型对象**。

Ja 1.0 通过 **`OutputContract<T>`** 提供端到端的结构化输出能力：自动生成 Draft 2020-12 Schema、自动选择原生结构化或工具回退策略、执行 5 步严格校验并在违规时触发有界自纠错。

## 1. 快速上手：`OutputContracts.forRecord`

```java
import io.github.kongweiguang.ja.agent.output.OutputContract;
import io.github.kongweiguang.ja.agent.output.OutputContracts;
import io.github.kongweiguang.ja.agent.run.AgentResult;
import io.github.kongweiguang.ja.agent.run.AgentRun;
import io.github.kongweiguang.ja.agent.tool.JaParam;
import io.github.kongweiguang.ja.ai.model.UserMessage;
import java.util.List;

// 1. 定义目标 Java Record（可用 @JaParam 补充字段语义描述）
public record IncidentReport(
        @JaParam(description = "严重级别：P0 / P1 / P2") String severity,
        @JaParam(description = "一句话根因总结") String summary,
        @JaParam(description = "建议执行的排查或修复动作列表") List<String> actionItems
) {}

// 2. 创建输出契约（自动生成 Draft 2020-12 Schema，默认 AUTO 策略 + 最多 2 次自纠错）
OutputContract<IncidentReport> contract =
        OutputContracts.forRecord("incident_report_v1", IncidentReport.class);

// 3. 发起强类型运行（期间 Agent 仍可自由调用业务工具查日志、查订单！）
AgentRun<IncidentReport> run = session.promptStructured(
        UserMessage.text("查询近 10 分钟支付超时日志，并输出结构化故障报告。"),
        contract);

// 4. 直接获取强类型解码结果
AgentResult<IncidentReport> result = run.result().toCompletableFuture().join();
if (result.isSuccess()) {
    IncidentReport report = result.value();
    System.out.println(report.severity() + ": " + report.summary());
}
```

::: tip 统一 `AgentRun<T>`，无需单独的运行类型
在 Ja 1.0 中，普通文本运行是 `AgentRun<String>`，结构化输出运行是 `AgentRun<IncidentReport>`。你也可以在 `RunRequest.<IncidentReport>builder().text(...).output(contract).operationKey(...).build()` 中同时结合幂等键与 `RunProfile` 使用！
:::

## 2. `OutputContracts` 工厂方法总览

| 工厂方法 | 返回类型 | 适用场景 |
| --- | --- | --- |
| `OutputContracts.forRecord(id, MyRecord.class)` | `OutputContract<MyRecord>` | 最推荐：从 Java Record 自动推导严格 Draft 2020-12 Schema |
| `OutputContracts.of(id, MyType.class, customSchema)` | `OutputContract<MyType>` | 需要精细控制 `enum` / `minimum` / `pattern` 等自定义 Schema 约束时 |
| `OutputContracts.json(id, customSchema)` | `OutputContract<JsonObject>` | 动态 Schema 场景，无需提前定义 Java 类，校验后直接得到 `JsonObject` |
| `OutputContracts.text()` | `OutputContract<String>` | 默认纯文本契约（`id = "text"`） |

所有契约都支持链式调整策略与最大纠错次数（合法范围 `0..5`，默认 `2`）：

```java
OutputContract<IncidentReport> strict = OutputContracts
        .forRecord("incident_report_v1", IncidentReport.class)
        .withStrategy(OutputStrategyMode.TOOL_FALLBACK)
        .withMaxCorrectionAttempts(3);
```

也可以在构建 `AgentRuntime` 时通过 `.outputContract(contract)` 预注册契约，并在 `RunProfile.builder(...).defaultOutputContractId("incident_report_v1")` 中绑定为该角色的默认输出格式。

## 3. 三种执行策略（`OutputStrategyMode`）

不同大模型与网关对原生结构化输出（`response_format: json_schema`）以及“同时携带工具 + 结构化输出”的支持差异很大。Ja 通过 `StructuredOutputCoordinator` 抹平这些差异：

| 策略模式 | 行为与选择逻辑 | 适用场景 |
| --- | --- | --- |
| **`AUTO`**（默认推荐） | 先检查当前 `ModelCapabilities` 是否支持 `nativeJsonSchema`（若本轮还有业务工具，同时检查 `nativeJsonSchemaWithTools`）且 Schema 通过 `ProviderSchemaSubsetValidator` 兼容校验；全部满足走原生模式，否则自动走工具回退。若运行期网关仍报 `UNSUPPORTED_RESPONSE_FORMAT`，自动降级到工具回退重试。 | 绝大多数生产场景，兼顾兼容性与速度 |
| **`NATIVE_JSON_SCHEMA`** | 强制使用模型原生的 JSON Schema 结构化输出协议，不注入合成工具；若网关不支持则明确报错，不静默降级。 | 明确绑定支持严格原生结构化输出的模型 |
| **`TOOL_FALLBACK`** | 向模型注入合成工具 **`ja_submit_output`**（参数 Schema 即目标契约 Schema），引导模型在调用完业务工具后通过 `ja_submit_output` 提交最终结构化结果。 | OpenAI 兼容网关、DeepSeek、旧版模型或含复杂 JSON Schema 关键字的场景 |

## 4. 5 步严格校验与有界自纠错闭环

即使开启了原生结构化输出，模型仍可能偶尔漏掉必填字段或违反枚举/格式约束。`StructuredOutputValidator` 与 `RunEngine` 内置了严密的校验与自纠错机制：

```text
模型提交候选 JSON（文本或 ja_submit_output 工具参数）
        │
        ▼ 5 步严格校验流水线（StructuredOutputValidator）
        ├─ 1. 严格 JSON 语法解析
        ├─ 2. 根节点必须为 JSON Object
        ├─ 3. NetworkNT 1.5.9 Draft 2020-12 Schema 全量校验
        ├─ 4. 严格 Jackson 反序列化为目标 Java 类型 T
        └─ 5. 规范化 JSON 序列化（canonicalJson）
        │
   ┌────┴──────────────────────────────────┐
   │ 校验通过（ValidationOutcome.Valid）     │ 校验失败（ValidationOutcome.Invalid）
   ▼                                       ▼
 写入最终结果并完成 AgentRun<T>      检查 correctionAttempts < contract.maxCorrectionAttempts()
                                   ├─ 未超限：
                                   │    1. 递增纠错计数，发出 OutputCorrectionRequested 事件
                                   │    2. 构造脱敏精简错误提示（最多 8 条违规，每条 ≤ 256 字符）
                                   │    3. 进入下一轮 finalOnly=true 纠错（原生清空工具 / 回退强制调 ja_submit_output）
                                   └─ 已耗尽：
                                        终止运行并抛出 JaException (OUTPUT_VALIDATION_FAILED / HTTP 422)
```

::: tip 与工具调用、HITL 审批完全正交
`promptStructured(...)` 并不会禁止 Agent 调用工具或触发人工审批。例如，你可以让 Agent 先调用 `query_order`、触发 `refund_order` 审批挂起，等待人工批准并完成退款后，最终以 `OutputContract<RefundSummary>` 输出一份强类型的退款结案报告！
:::
