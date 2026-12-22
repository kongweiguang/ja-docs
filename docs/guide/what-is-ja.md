<!-- @author kongweiguang -->

# Ja 是什么？

Ja 是一个纯 Java 21 后端 AI Agent 运行时。它把模型调用、工具执行、会话状态、审批和扩展组合成显式边界，适合需要长期运行、租户隔离和可审计流程的服务端应用。

## 设计取舍

Ja 采用 Pi 风格的双层执行循环：内层循环处理模型产生的工具批次与 steering 消息；外层循环处理当前运行结束后的 follow-up 消息。会话记录为追加式树结构，分支只移动当前 tip，不复制整段历史。核心 API 使用 Java 类型和可替换端口，具体模型协议、持久化、MCP、Skills 与监控由独立模块接入。

| 方案 | 适用边界 | Ja 的差异 |
| --- | --- | --- |
| 厂商模型 SDK | 单一供应商 API 调用 | Ja 以协议适配器与 `ModelRef` 路由，业务代码不依赖厂商 SDK |
| 进程外 Agent 运行时 | 能接受额外运行时和 IPC | Ja 的 Agent 核心在 JDK 21 进程内运行 |
| 大型一体化 AI 平台 | 需要平台整套约定和组件 | Ja 将模型、状态、审批和可观测性拆为可选边界 |
| Ja | Java 后端 Agent 服务 | 以显式状态、租户键、运行句柄和持久化端口组织长流程 |

## 八模块全景

| 模块 | 主要职责 |
| --- | --- |
| `ja-ai` | 模型与消息类型、OpenAI Completions / Responses、Anthropic Messages、Mock、附件和有界事件流 |
| `ja-agent-core` | 双层循环、工具、会话树、审批、结构化输出、子任务、Memory 与 JSONL 存储 |
| `ja-agent-store-jdbc` | JDBC SessionStore 与 ApprovalStore；支持 PostgreSQL、MySQL、H2 |
| `ja-agent-mcp` | Streamable HTTP MCP 客户端、懒发现和远端工具适配 |
| `ja-agent-skills` | `SKILL.md` 来源、简短目录注入和按需读取 |
| `ja-agent-observability` | Micrometer 指标及 Observation 中间件 |
| `ja-agent-spring-boot-starter` | Spring Boot 自动配置、`@JaTool` 扫描和 `AgentSseBridge` |
| `ja-agent-solon-starter` | Solon SPI 自动配置、显式 `Props` 绑定、`@JaTool` 扫描与可选 `solon-web-sse` `AgentSseBridge` |

```text
Spring Boot / Solon 应用 ── starter / SSE ─┐
                                           ├── ja-agent-core ── ja-ai ── HTTP 协议适配器
纯 Java 应用 ─────────────── Ja.agent() ───┘       │
                                  ┌────────┼────────┬──────────┐
                                JDBC      MCP     Skills   Observability
```

核心模块 `ja-ai` 和 `ja-agent-core` 不依赖 Spring、Solon 或 Micrometer。扩展模块通过端口和 `AgentExtension` / middleware 组合进运行时。

## 版本和要求

- Ja `0.3.0`，Apache-2.0。
- JDK 21+，编译目标为 `--release 21`，不需要 preview flags。
- Spring Boot Starter 基于 Spring Boot `3.5.14`，Solon Starter 基于 Solon `4.1.1`（`solon-web-sse` 为可选）；其他集成按需引入。

[快速开始](/guide/quickstart) · [模块与依赖基线](/reference/modules-and-deps)
