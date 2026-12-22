---
layout: home
hero:
  name: Ja 1.0
  text: 极简纯 Java 21 后端 AI Agent 运行时框架
  tagline: 汲取 Pi 双层循环与树形会话精髓，提供持久化工具账本、统一 HITL 挂起、多租户 JDBC、Skills 与沙箱工作区的生产级 Agent 核心。
  image:
    src: /ja-icon.png
    alt: Ja framework icon
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/quickstart
    - theme: alt
      text: 架构总览
      link: /guide/what-is-ja
    - theme: alt
      text: GitHub
      link: https://github.com/kongweiguang/Ja
    - theme: alt
      text: Maven Central
      link: https://central.sonatype.com/artifact/io.github.kongweiguang/ja-agent-core
features:
  - icon: ☕
    title: 纯 Java 21，零厂商 SDK 绑定
    details: 基于 JDK 21 虚拟线程、Record 与 Sealed Interface；核心库零 Spring、Solon、JDBC、Micrometer 依赖，内置 OpenAI / Anthropic / Gemini 原生流式协议适配。
  - icon: ↻
    title: Pi 双层循环与树形会话
    details: 6 阶段 RunEngine 驱动工具批与 Steering / Follow-up 双队列；只追加树形会话支持零拷贝分支、CAS 乐观锁与三层渐进式上下文压缩。
  - icon: 🛡
    title: 持久化工具账本与崩溃恢复
    details: 所有工具批执行前原子落盘 ToolIntent 与 Checkpoint；租约防脑裂阻断重复副作用，支持自动崩溃恢复与 OUTCOME_UNKNOWN 人工核对闭环。
  - icon: ◉
    title: 统一 HITL 审批与交互提问
    details: 一套 SuspensionBatch 统一承载工具审批、内置 ask_user 结构化提问与子任务等待；挂起零副作用释放租约，支持跨请求与跨节点恢复。
  - icon: ◎
    title: 强类型结构化输出与多模态
    details: 基于 Draft 2020-12 JSON Schema 校验并解码为 Java Record，支持 AUTO / NATIVE_JSON_SCHEMA / TOOL_FALLBACK 自纠错与原生图片/PDF 附件预算。
  - icon: ◈
    title: 7 大可选扩展与双框架 Starter
    details: 按需组合 10 表多租户 JDBC、Streamable HTTP MCP、文件系统/JDBC 懒加载 Skills、纯 JDK Workspace、Docker 沙箱、30 项 Micrometer 指标及 Spring Boot / Solon Starter。
---

<!-- @author kongweiguang -->

## 从你的目标开始

先选最贴近当前场景的入口，再按需逐步接入扩展能力：

| 你的目标 | 推荐入口 |
| --- | --- |
| 理解 Ja 1.0 架构、模块边界与核心不变量 | [架构总览与设计理念](/guide/what-is-ja) |
| 5 分钟跑通第一个纯 Java 流式 Agent 与工具调用 | [快速开始](/guide/quickstart) |
| 接入 Spring Boot 3.5 或 Solon 4.1 并提供可重连 SSE | [Spring Boot 集成](/guide/spring-boot) · [Solon 集成](/guide/solon) |
| 搞懂 6 阶段执行引擎、双队列、治理预算与 27 种事件 | [运行时、双层循环与事件体系](/core/runtime-and-loop) |
| 构建生产级持久化、崩溃恢复与人工审批/提问工作流 | [持久化状态机与崩溃恢复](/core/durability-and-recovery) · [HITL 审批与交互提问](/core/hitl-approval) |
| 挂载 JDBC、MCP、Skills、Workspace、Docker 沙箱与可观测性 | [扩展体系总览](/integrations/overview) |
| 编写零凭据确定性测试并核对上线清单 | [确定性测试与 Testkit](/reference/testing-and-testkit) · [上生产指南](/reference/production-guide) |

## Ja 1.0 全景能力版图

```text
应用接入层   纯 Java API (Ja.agent())  |  Spring Boot 3.5 Starter  |  Solon 4.1 Starter
                                      ▼
核心运行时   ja-agent-core (零外部框架依赖)
            ├─ 执行引擎: RunEngine (6 阶段) · Pi 双层循环 · Steering / Follow-up 双队列
            ├─ 持久状态: AgentStore 5 端口 · Tree Session + CAS · ToolIntent 账本 · 崩溃恢复
            ├─ 协作能力: 统一 SuspensionBatch (审批/ask_user/子任务) · OutputContract · Sub-run
            └─ 上下文层: 3 层渐进压缩 (Prune/Threshold/Overflow) · RunProfile · Budget · LoopGuard
                                      ▼
模型协议层   ja-ai (OkHttp 4.12 + Jackson 2.19)
            └─ OpenAI Completions · OpenAI Responses · Anthropic Messages · Google Gemini · Mock
                                      ▼
可选扩展层   extensions/ (按需引入，根包与 ArtifactId 1:1 对齐)
            ├─ ja-agent-store-jdbc      (10 表 PostgreSQL 16 / MySQL 8.4 / H2 事务存储)
            ├─ ja-agent-mcp             (Streamable HTTP MCP 客户端 + Stdio 传输 SPI)
            ├─ ja-agent-skills          (懒加载 SKILL.md 目录 + 多租户 SkillScope 隔离)
            ├─ ja-agent-skills-jdbc     (单表 ja_skill 读写分离数据库技能源)
            ├─ ja-agent-workspace       (纯 JDK SANDBOXED / ROOTED 文件工作区与工具)
            ├─ ja-agent-sandbox-docker  (零重依赖 Docker CLI 隔离沙箱，默认 network=none)
            └─ ja-agent-observability   (30 项 Micrometer 指标 + 7 项 Observation + OTel W3C 桥)
```

::: tip 版本说明
本站点完整对应 **Ja 1.0.0** 架构与 API（涵盖 Phase 10 统一能力包结构、持久化工具批、`ja-agent-skills-jdbc`、`ja-agent-workspace`、`ja-agent-sandbox-docker` 与 `ja-agent-testkit`）。如果你正在从 `0.3.x` 迁移，请参阅 [变更日志与 v1.0.0 升级指南](/reference/changelog)。
:::
