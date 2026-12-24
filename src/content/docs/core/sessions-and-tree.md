---
title: 会话树、分支与三层渐进压缩
description: 掌握多租户 SessionKey、Append-Only Tree Session、零拷贝分支、CAS 乐观锁与三层渐进式上下文压缩。
---

<!-- @author kongweiguang -->

Ja 用 **只追加树形会话（Tree Session） + CAS 乐观锁** 管理多租户状态演进与回溯，用 **三层渐进式上下文管理** 解决长程任务窗口溢出问题。

## 1. 多租户标识：`SessionKey`

Ja 中一切持久化实体都强制绑定三元组 **`SessionKey(tenantId, userId, sessionId)`**：

```java
import io.github.kongweiguang.ja.agent.session.SessionKey;

SessionKey key = new SessionKey("tenant-acme", "user-42", "session-001");
SessionKey simple = SessionKey.of("session-001"); // 单机演示简写，归一化为 default
```

## 2. 只追加树形会话与零拷贝分支

```mermaid
flowchart LR
    R["root (User: 分析 Q3 报表)"]
    E1["e1 (Assistant + ToolResult)"]
    E2["e2 (User: 按华东区拆解)"]
    E3["e3 (Assistant: 华东分析)"]
    E4["e4 (User: 按产品线拆解)"]
    E5["e5 (Assistant: 产品线分析) ★ tipEntryId"]
    R --> E1
    E1 --> E2 --> E3
    E1 --> E4 --> E5
```

- 节点类型（`EntryType`）：`MESSAGE`、`COMPACTION`、`BRANCH_SUMMARY`、`CUSTOM`。
- 零拷贝分支：`session.branch("e1")` 仅通过 CAS 更新 `tipEntryId` 与 `version`，绝不复制历史节点；版本冲突抛出 **`SessionConflictException`（`A0409`）**。

## 3. 上下文组装顺序与 `PromptSection`

`PREPARE_TURN` 阶段按稳定顺序组装上下文（利于 Prompt Caching）：
1. `SystemMessage`：基础 `systemPrompt` + 按 `order` 升序排列的 `PromptSection`。
2. 动态 `ContextContributor`（仅当轮生效，如多租户 Skills 目录）。
3. 有效对话历史（`COMPACTION` 节点映射为非特权 `<previous-context-summary>` `UserMessage`）。
4. `AgentMiddleware.transformContext(...)` 请求级变换。

:::caution[注意 `PromptSection` 参数顺序]
构造签名为 **`new PromptSection(String name, int order, String content)`**——`order` 在 `content` 之前！
:::

## 4. 三层渐进式上下文压缩

```mermaid
flowchart TD
    T1["Tier 1: ObservationPruner (请求级旧工具输出裁剪)<br/>零模型调用 · 不改库 · 尊重 prunable=false"]
    D1{"仍超 autoCompactThreshold (80%)?"}
    T2["Tier 2: CompactionPlanner + SummaryGenerator<br/>原子轮次/Split-Turn 切割 · 落盘 COMPACTION 节点"]
    D2{"上游仍报超窗 (C0212 / A0413)?"}
    T3["Tier 3: ContextOverflowClassifier<br/>响应式应急压缩并重试 (默认最多 1 次)"]

    T1 --> D1
    D1 -- 是 --> T2 --> D2
    D1 -- 否 --> D2
    D2 -- 是 --> T3
```

- **真实用量校准（`UsageAnchor`）**：每次模型响应后用真实用量进行有界自校准。
- **两种摘要器**：`DeterministicSummaryGenerator`（默认，零成本本地尾部保留）与 `ModelSummaryGenerator`（分块增量，`ja.cacheRetention=none`，响应 `CancellationToken` 与 `RunBudget.deadline`）。

```java
import io.github.kongweiguang.ja.agent.context.CompactionOutcome;
import io.github.kongweiguang.ja.agent.context.CompactionRequest;
import io.github.kongweiguang.ja.agent.context.ContextBudget;
import io.github.kongweiguang.ja.agent.context.ContextPolicy;
import io.github.kongweiguang.ja.agent.context.DefaultCompactionStrategy;
import io.github.kongweiguang.ja.agent.context.SummaryGenerator;

ContextBudget budget = new ContextBudget(128_000, 8_192, 0.80, 4);
ContextPolicy policy = ContextPolicy.fromBudget(budget);

AgentRuntime runtime = Ja.agent()
        .model(model)
        .compaction(policy, new DefaultCompactionStrategy(SummaryGenerator.deterministic()))
        .build();

CompactionOutcome outcome = session.compact(CompactionRequest.manual("重点保留已确认的订单号与退款规则"));
```
