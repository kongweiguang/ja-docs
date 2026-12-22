<!-- @author kongweiguang -->

# 子任务协作（Sub-run）

Sub-run 将工作委派到子会话和独立 `AgentRun`，而不是把每个子任务塞进父会话的同一条历史。子任务得到创建时冻结的上下文种子；之后父会话变化不会改变该快照。

## 策略边界

`SubRunPolicy` 包含 `maxDepth`、`maxConcurrentChildren`、`inheritAttachments` 和 `allowedTools`。默认深度为 2、每个 parent run 最多 4 个并发 child，附件默认不继承。正深度必须配置至少一个并发槽；深度与并发上限在创建 child session 前检查。

| 控制 | 作用 |
| --- | --- |
| 最大深度 | 限制 child 递归继续委派 |
| 并发上限 | 控制单个 parent run 的活动 child 数 |
| 工具 allowlist | 空集合继承 parent tools；非空时只暴露指定工具 |
| 附件继承 | 仅在策略显式允许且 parent attachment 已授权时传递 |
| 取消 | parent 结束或取消时可联动处理活动 children |

## 两种入口

- 内置工具 `delegate_subtask` 让模型按工具 schema 委派；运行结束后可取回 child 结果。
- 应用代码可用 `AgentSession.spawnChild(...)` 创建 child handle，以明确的 `ChildRunRequest` 提供任务、工具和隔离策略。

每个 child 拥有独立 SessionKey、历史、运行队列和事件流；结果通过 child handle 汇回父任务。不要在 child 里默认开放 parent 的全部敏感工具；为 `allowedTools` 设置最小集合，并把子任务输入当作跨权限边界数据重新审查。

::: tip 显式启用模型委派
配置 sub-run 上限并不自动等于向模型暴露委派工具。Starter 的 `ja.agent.subrun.enable-subtask-tool` 控制内置工具是否注册；纯 Java builder 也提供对应开关。
:::

[运行时与队列](/core/runtime-and-loop) · [工具守卫](/core/tools-and-guardrails)
