---
title: 子任务协作（Sub-run）
description: 使用隔离的子运行派生、内置协作工具与 AgentAsTool 编排多步骤与多专家协作，并受持久化深度与并发准入控制。
---

<!-- @author kongweiguang -->

Ja 0.3.4 原生支持**子任务协作（Sub-run）**：从父运行派生出拥有独立会话 ID 和冻结上下文种子的子运行，受持久化深度、并发数、工具白名单与附件继承策略严格约束。

## 1. 隔离模型

```mermaid
flowchart LR
    P["父会话 / 父 Run (depth = 0)"]
    AD["store.admitChildRun<br/>(事务校验 maxDepth & maxConcurrentChildren)"]
    C["子会话 / 子 Run (depth = 1 · 独立 RunProfile / OutputContract)"]
    W["发出 SubRunEnded · 自动唤醒父 Run CHILD_WAIT"]
    P --> AD --> C --> W
```

## 2. 三种协作模式

### 模式 A：代码显式编排（`spawnChild` & `waitForChildren`）

```java
import io.github.kongweiguang.ja.agent.output.OutputContracts;
import io.github.kongweiguang.ja.agent.subrun.ChildRunHandle;
import io.github.kongweiguang.ja.agent.subrun.ChildRunRequest;
import io.github.kongweiguang.ja.agent.subrun.ChildRunResult;

ChildRunHandle<String> child = session.spawnChild(
        parentRunId, ChildRunRequest.isolated("排查支付网关近一小时超时根因"));
ChildRunResult<String> res = child.result().toCompletableFuture().join();
System.out.println("摘要: " + res.summaryText()); // 注意是 summaryText() 而非 summary()

record SecurityAudit(boolean passed, String summary) {}
ChildRunHandle<SecurityAudit> auditChild = session.spawnChild(
        parentRunId,
        ChildRunRequest.<SecurityAudit>builder()
                .profileId("security-auditor")
                .task("审查本次变更的 SQL 与权限配置")
                .inheritContext(true)
                .output(OutputContracts.forRecord("security_audit_v1", SecurityAudit.class))
                .build());
```

### 模式 B：模型自主委派（`enableSubtaskTool(true)`）

自动注册 4 个内置工具：`delegate_subtask`（`NEVER`）、`get_subtask_result`（`SAFE`）、`wait_subtasks`（`SAFE`，触发 `CHILD_WAIT` 挂起释放租约）、`cancel_subtask`（`SAFE`，返回 `CancelResult`）。

### 模式 C：专家封装（`AgentAsTool`）

```java
import io.github.kongweiguang.ja.agent.subrun.AgentAsTool;
import java.time.Duration;

AgentTool sqlExpert = AgentAsTool.builder("sql-expert")
        .description("将复杂的数据库慢查询分析委派给 SQL 专家子 Agent")
        .timeout(Duration.ofSeconds(90))
        .build();
```

## 3. `SubRunPolicy` 默认准入控制

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `maxDepth` | `2` | 最大嵌套深度（父为 `0`），设为 `0` 禁用 |
| `maxConcurrentChildren` | `4` | 单父同时活跃的最大子任务数 |
| `inheritAttachments` | `false` | 是否继承多模态附件引用 |
| `allowedTools` | `Set.of()` | 子任务允许工具白名单（与 Profile 取交集） |
