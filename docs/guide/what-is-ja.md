<!-- @author kongweiguang -->

# Ja 是什么？

Ja 是一个用纯 Java 21 写的后端 AI Agent 运行时框架，开源协议为 Apache-2.0。它借鉴了 Pi 的双层循环与树形会话设计，目标很简单：**让你在熟悉的 Java 后端进程里，用清晰的接口跑起可控、可恢复、多租户隔离的 Agent。**

## 它解决什么问题？

只接一个大模型 HTTP 接口很简单，但一旦上线做业务 Agent，很快就会碰到几件绕不开的事：

- 模型要连续调好几个工具，怎么控制顺序、并发、参数校验和超大返回值？
- 多用户同时对话，怎么做到同一会话不并发写乱、不同租户数据严格隔离？
- 退款、删库这类敏感动作，怎么在真正执行前停下来等人工审批，批准后再接着跑？
- 前端断网刷新，怎么让后台任务继续跑并从断点续传流式事件？
- 换模型供应商（OpenAI / Anthropic / DeepSeek / 本地网关）时，怎么不把业务代码重写一遍？

Ja 把这些能力收在核心运行时和几个按需引入的扩展模块里，不捆绑 Web 框架、数据库或厂商 AI SDK。

| 方案 | 常见边界 | Ja 的做法 |
| --- | --- | --- |
| 直接调厂商 SDK | 擅长单轮补全，缺少会话、工具批处理、审批与恢复 | 用 `ModelRef` 与内置协议适配器统一路由，核心零厂商 SDK |
| 进程外 Python / Node Agent | 需要额外部署第二套运行时和 IPC 通信 | Agent 核心直接运行在 JDK 21 进程内，复用现有 Java 服务 |
| 重型一体化 AI 平台 | 全家桶强绑定 Web、向量库与厂商 SDK | 模型、存储、MCP、Skills、监控与 Web Starter 全部按需拆开 |

## 三种接入方式

```text
纯 Java 应用 ─────────── Ja.agent() ──────────┐
Spring Boot 3.5 应用 ─── spring-boot-starter ─┼── ja-agent-core ── ja-ai ── HTTP 协议适配器
Solon 4.1 应用 ───────── solon-starter ───────┘           │
                                          ┌───────────────┼───────────────┬──────────────┐
                                        JDBC             MCP            Skills     Observability
```

1. **纯 Java 应用**：只引 `ja-agent-core`，用 `Ja.agent()` 链式组装，零 Spring / Solon 依赖。
2. **Spring Boot 3.5 服务**：引 `ja-agent-spring-boot-starter`，自动装配运行时、扫描 `@JaTool` Bean、提供可重连 `AgentSseBridge`。
3. **Solon 4.1 服务**：引 `ja-agent-solon-starter`（可选加 `solon-web-sse`），通过 Solon SPI 自动装配并支持可重连 `SseEmitter`。

## 八模块全景

| 模块 | 一句话职责 |
| --- | --- |
| `ja-ai` | 模型路由、消息与附件类型、OpenAI Completions / Responses、Anthropic Messages、Mock 与有界 `EventStream` |
| `ja-agent-core` | 双层循环、工具与守卫、树形会话（Memory / JSONL）、HITL 审批、结构化输出、子任务委派 |
| `ja-agent-store-jdbc` | 多租户 JDBC 持久化适配器，支持 PostgreSQL 16、MySQL 8.4 与 H2（7 张 `ja_*` 表） |
| `ja-agent-mcp` | Streamable HTTP MCP 客户端与远程工具懒发现扩展 |
| `ja-agent-skills` | `SKILL.md` 技能源（文件系统 / Classpath / 内存）与按需读取工具 `read_skill` |
| `ja-agent-observability` | 低基数 Micrometer 指标与 `Observation` 中间件 |
| `ja-agent-spring-boot-starter` | Spring Boot `3.5.14` 自动装配、`@JaTool` 扫描与可重连 SSE 桥 |
| `ja-agent-solon-starter` | Solon `4.1.1` SPI 自动装配、显式 `Props` 绑定、`@JaTool` 扫描与可选 `solon-web-sse` SSE 桥 |

核心模块 `ja-ai` 和 `ja-agent-core` 不依赖 Spring、Solon 或 Micrometer；Maven Enforcer 会自动拦截厂商 AI SDK 和 Jackson 3。

## 版本与环境

- 当前版本：`0.3.0`（Apache-2.0），已发布到 Maven Central。
- 运行环境：JDK 21+，编译目标 `--release 21`，无需 `--enable-preview`。
- 完整坐标与依赖基线见[模块与依赖](/reference/modules-and-deps)。

[快速开始](/guide/quickstart) · [Spring Boot 集成](/guide/spring-boot) · [Solon 集成](/guide/solon) · [AI 编程 Skill](/guide/ai-skill)
