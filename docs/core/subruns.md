<!-- @author kongweiguang -->

# 子任务协作（Sub-run）

遇到大任务时，把所有排查日志和中间推理都塞进主会话，上下文很快会又长又乱。Ja 的 Sub-run 可以从当前会话派生一个**独立子会话和独立 `AgentRun`**，干完活只把摘要结果交回父任务。

## 隔离原则

子任务创建时会拿到一份**冻结的上下文种子**（也可以选择完全不继承上下文）；之后父会话的变化不会影响子任务，子任务产生的大量中间工具输出也不会污染父会话。

```text
父会话 (parentRunId)
  ├── 子任务 A (独立 SessionKey / 历史 / 队列 / 事件流) ──► 仅返回摘要结果
  └── 子任务 B (独立 SessionKey / 历史 / 队列 / 事件流) ──► 仅返回摘要结果
```

## 方式 1：让模型自己委派（`delegate_subtask`）

打开 `enableSubtaskTool(true)` 并配置 `SubRunPolicy`，模型就能在需要时自动调用内置的 `delegate_subtask` 工具：

```java
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.application.AgentRuntime;
import io.github.kongweiguang.ja.agent.domain.subrun.SubRunPolicy;
import java.util.Set;

SubRunPolicy policy = new SubRunPolicy(
        2,                        // maxDepth：最多嵌套 2 层
        4,                        // maxConcurrentChildren：单个父运行最多 4 个并发子任务
        false,                    // inheritAttachments：默认不继承父附件
        Set.of("read_log"));      // allowedTools：最小权限白名单（空集合表示继承父工具）

AgentRuntime runtime = Ja.agent()
        .model(model)
        .toolsFromObject(myTools)
        .subRunPolicy(policy)
        .enableSubtaskTool(true)
        .build();
```

在 Spring Boot / Solon 中对应配置 `ja.agent.subrun.*`（其中 `enable-subtask-tool: true` 默认关闭，需要显式打开）。

## 方式 2：在业务代码里显式派生

如果你的编排逻辑想由 Java 代码控制，直接调用 `session.spawnChild(...)`：

```java
import io.github.kongweiguang.ja.agent.domain.subrun.ChildRunHandle;
import io.github.kongweiguang.ja.agent.domain.subrun.ChildRunRequest;

// 隔离上下文的子任务（也可以用 ChildRunRequest.of("...") 继承冻结后的父上下文快照）
ChildRunHandle child = session.spawnChild(
        parentRun.runId(),
        ChildRunRequest.isolated("分析过去 1 小时的超时日志并总结 3 条可能根因。"));

// 子任务有独立的事件流和取消方法
// child.abort("不再需要该分析");

var childResult = child.result().toCompletableFuture().join();
System.out.println("子会话：" + child.sessionKey().sessionId());
System.out.println("结果：" + childResult.summary());
```

::: tip 最小权限建议
别默认给子任务开放父会话的全部写操作工具。通过 `SubRunPolicy.allowedTools` 只传它真正需要的只读工具，把子任务输出当作需要复核的数据。
:::

[运行时与双层循环](/core/runtime-and-loop) · [工具与安全守卫](/core/tools-and-guardrails)
