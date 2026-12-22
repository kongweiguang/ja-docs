<!-- @author kongweiguang -->

# 会话树、分支与三层渐进压缩

长程 Agent 的两大核心挑战是：**多租户会话状态如何安全演进与回溯**，以及**对话越来越长之后如何在不丢失关键目标的前提下控制上下文窗口**。Ja 用 **只追加树形会话（Tree Session） + CAS 乐观锁** 解决前者，用 **三层渐进式上下文管理** 解决后者。

## 1. 多租户标识：`SessionKey`

Ja 中一切持久化实体（会话、节点、附件、运行、检查点、工具意图、挂起批、事件日志）都强制绑定三元组 **`SessionKey(tenantId, userId, sessionId)`**：

```java
import io.github.kongweiguang.ja.agent.session.SessionKey;

// 推荐：生产环境显式传入服务端鉴权后的三元组
SessionKey key = new SessionKey("tenant-acme", "user-42", "session-001");

// 单机演示/测试简写（tenantId 与 userId 自动归一化为 "default"）
SessionKey simple = SessionKey.of("session-001");
```

- 在 `InMemoryAgentStore` 中，按完整 `SessionKey` 隔离内存状态；
- 在 `JsonlAgentStore` 中，通过 SHA-256 哈希分区映射存储路径，彻底隔绝路径穿越与跨租户碰撞；
- 在 `JdbcAgentStore` 中，全部 10 张表的复合主键与外键均以 `(tenant_id, user_id, session_id)` 开头，在数据库层实现物理隔离。

## 2. 只追加树形会话与零拷贝分支

与传统“线性 List 覆盖写”不同，Ja 的会话历史是一棵 **Append-Only 树**：每条 `SessionEntry` 都有唯一 `id` 和 `parentId`，会话头 `SessionSnapshot` 只维护当前活跃分支指针 `tipEntryId` 与乐观锁版本号 `version`。

```text
root (User: 分析 Q3 报表)
 └── e1 (Assistant + ToolResult: 读取报表数据)
      ├── e2 (User: 按华东区拆解) ──▶ e3 (Assistant: 华东分析)
      └── e4 (User: 按产品线拆解) ──▶ e5 (Assistant: 产品线分析)  ◀── tipEntryId
```

### 节点类型（`EntryType`）

| `EntryType` | 含义 |
| --- | --- |
| `MESSAGE` | 常规 `UserMessage`、`AssistantMessage` 或 `ToolResultMessage` |
| `COMPACTION` | 上下文压缩边界节点（携带 `CompactionPayload` 摘要与截断锚点，不删除历史原始节点） |
| `BRANCH_SUMMARY` | 分支切换时可选记录的分支摘要 |
| `CUSTOM` | 业务扩展自定义条目 |

### 零拷贝分支切换与历史读取

想从历史某个节点 `e1` 切出一条新探索路径，只需调用 `session.branch(targetEntryId)`——它仅原子更新 `tipEntryId` 并递增 `version`，**不复制任何历史节点**，原有分支仍完整保留以便审计或切回：

```java
import io.github.kongweiguang.ja.agent.session.SessionReadView;
import io.github.kongweiguang.ja.agent.session.SessionSnapshot;
import io.github.kongweiguang.ja.agent.session.SessionTree;

// 1. 查看整棵会话树与所有分支叶子
SessionTree tree = session.readTree();
var allBranches = tree.branches();

// 2. 轻量读取当前活跃路径（仅加载最近压缩边界之后的活跃节点）
SessionReadView active = session.readActive();

// 3. 零拷贝切回历史节点 e1 开辟新分支（内部走 CAS 乐观锁）
SessionSnapshot branched = session.branch("e1");
```

### CAS 乐观并发控制

每次变更会话（追加条目、分支、压缩、更新元数据）都会校验 `expectedVersion` 与 `expectedTipEntryId`。如果并发写入导致版本不匹配或执行租约过期，存储层会立即抛出 **`SessionConflictException`**（错误码 **`A0409`**），绝不发生静默覆盖。

## 3. 每轮请求如何组装上下文？

在 `PREPARE_TURN` 阶段，`RequestPlanner` 与 `ContextManager` 按稳定顺序为模型组装本轮输入，确保**静态前缀稳定（利于 Prompt Caching）**、**动态事实最新**：

```text
1. SystemMessage
   ├─ 基础 systemPrompt
   └─ 按 order 升序拼接的 PromptSection（例如 Skills 目录 order=100、自定义规范）
2. 动态 ContextContributor 贡献内容（如多租户 Skills、当前业务配额等，仅本轮生效）
3. 有效对话历史（ContextManager.project(SessionReadView)）
   ├─ 若存在 COMPACTION 节点 → 以非特权 UserMessage <previous-context-summary> 呈现历史摘要
   └─ 压缩边界之后的活跃 User / Assistant / ToolResult 消息
4. AgentMiddleware.transformContext(...) 责任链做请求级变换（不改写持久化历史）
```

::: warning 注意 `PromptSection` 参数顺序
`PromptSection` 的构造签名是 **`new PromptSection(String name, int order, String content)`**——`order` 在 `content` 之前！数值越小排在系统提示词越靠前。
:::

## 4. 三层渐进式上下文压缩

当任务持续几十轮或工具返回大量数据时，Ja 通过 **`ContextManager`** 提供**三层渐进式防线**，在尽量保留高保真原始上下文的同时，彻底杜绝超窗崩溃：

```text
           ┌──────────────────────────────────────────────────────────┐
           │ Tier 1: 请求级旧工具输出裁剪 (ObservationPruner)             │
           │ 不改库、零模型调用！将超出 protectRecentTokens 的旧工具大输出   │
           │ 缩略为预览文本（尊重 prunable=false 工具），立即释放大量 Token  │
           └────────────────────────────┬─────────────────────────────┘
                                        │ 仍超过 autoCompactThreshold (默认 80%)
                                        ▼
           ┌──────────────────────────────────────────────────────────┐
           │ Tier 2: 阈值驱动持久化压缩 (CompactionPlanner + Summary)    │
           │ 按原子轮次边界（含单轮长工具循环 Split-Turn）切割旧历史，      │
           │ 用 Deterministic 或 Model 摘要生成器写入 COMPACTION 节点，    │
           │ 将上下文压回到 targetUtilization (默认 55%) 以下              │
           └────────────────────────────┬─────────────────────────────┘
                                        │ 即使预测未超限，模型接口仍报超窗错误
                                        ▼
           ┌──────────────────────────────────────────────────────────┐
           │ Tier 3: 超窗响应式自愈恢复 (ContextOverflowClassifier)      │
           │ 识别 OpenAI/Anthropic/Gemini 超窗错误码 (C0212 / A0413)，    │
           │ 自动执行一次有界应急压缩（默认最多 1 次）并重发本轮模型调用     │
           └──────────────────────────────────────────────────────────┘
```

### 真实用量校准（`UsageAnchor`）

启发式 Token 估算（`DefaultTokenEstimator`）往往存在误差。每次模型调用返回真实 `Usage` 后，`ContextManager` 会记录归一化后的 **`UsageAnchor`** 并进行有界自校准（`calibrationRatio`），使后续上下文占用率评估与压缩时机更加精准；同时历史附件的 Token 估算仅依赖元数据，无需反复加载二进制大对象。

### 两种内置摘要生成器（`SummaryGenerator`）

| 实现类 | 原理与优势 | 适用场景 |
| --- | --- | --- |
| **`DeterministicSummaryGenerator`**（默认） | 纯本地确定性算法，按比例保留尾部关键内容，**零额外模型调用、零延迟、零成本、绝不编造** | 默认开箱、延迟敏感、或离线/预算受限服务 |
| **`ModelSummaryGenerator`** | 调用指定模型（可与主模型解耦，例如用便宜小模型做摘要）执行增量/分块结构化摘要（`ja.cacheRetention=none`，内置 `maxSummaryCalls` 上限与确定性回退） | 超长调研/代码重构等需要高质量语义压缩的场景 |

### 配置示例与手动触发压缩

```java
import io.github.kongweiguang.ja.agent.context.CompactionOutcome;
import io.github.kongweiguang.ja.agent.context.CompactionRequest;
import io.github.kongweiguang.ja.agent.context.ContextBudget;
import io.github.kongweiguang.ja.agent.context.ContextPolicy;
import io.github.kongweiguang.ja.agent.context.ContextUsage;
import io.github.kongweiguang.ja.agent.context.DefaultCompactionStrategy;
import io.github.kongweiguang.ja.agent.context.SummaryGenerator;

// 1. 构建自定义上下文预算与策略
ContextBudget budget = new ContextBudget(
        128_000, // contextWindowTokens: 模型窗口上限
        8_192,   // outputReserveTokens: 输出预留（与 CompletionRequest.maxTokens 解耦）
        0.80,    // autoCompactThreshold: 达到 80% 触发自动压缩
        4        // keepRecentTurns: 至少保留最近 4 轮原始对话
);
ContextPolicy policy = ContextPolicy.fromBudget(budget);

AgentRuntime runtime = Ja.agent()
        .model(model)
        .compaction(policy, new DefaultCompactionStrategy(SummaryGenerator.deterministic()))
        .build();

// 2. 运行时随时查询当前上下文占用率
ContextUsage usage = session.contextUsage();

// 3. 按需手动触发压缩（支持自定义摘要指令与幂等键）
CompactionOutcome outcome = session.compact(CompactionRequest.manual("重点保留已确认的订单号与退款规则"));
if (outcome.isApplied()) {
    System.out.println("压缩完成，新边界摘要长度: " + outcome.payload().summary().length());
} else {
    // status 可能为 SKIPPED（如 BELOW_THRESHOLD / NO_TOKEN_GAIN）、FAILED 或 CANCELLED
    System.out.println("跳过或未应用: " + outcome.status() + " reason=" + outcome.reason());
}
```

### `ContextPolicy` 关键参数速查

| 参数 | 默认计算基准 | 说明 |
| --- | --- | --- |
| `autoEnabled` | `true` | 是否允许达到阈值时自动压缩 |
| `safetyMarginTokens` | `min(2048, usable / 10)` | 安全余量，防止边界误差触发超窗 |
| `keepRecentTokens` | `min(16384, usable / 2)` | 压缩后尽量保留的近期原始消息 Token 数 |
| `targetUtilization` | `min(0.55, autoCompactThreshold)` | 压缩后的目标窗口占用比例 |
| `protectedToolTokens` | `min(8192, usable / 4)` | Tier-1 裁剪时受保护的近期工具输出 Token 预算 |
| `maxSummaryTokens` | `min(3072, max(256, outputReserve))` | 摘要文本自身的最大 Token 预算 |
| `maxSummaryCalls` | `4` | 分块模型摘要的最大调用次数上限 |
| `observationPruningEnabled` | `true` | 是否开启 Tier-1 旧工具输出裁剪 |
| `overflowRecoveryEnabled` / `maxOverflowRecoveryAttempts` | `true` / `1` | 是否开启 Tier-3 超窗应急压缩及重试次数 |
