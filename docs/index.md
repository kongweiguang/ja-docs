---
layout: home
hero:
  name: Ja 0.3.0
  text: 极简纯 Java 21 后端 AI Agent 运行时框架
  tagline: 沿用 Pi 双层循环与轻量组合方式，为多租户服务提供可审计、可恢复的 Agent 执行核心。
  image:
    src: /ja-icon.png
    alt: Ja framework icon
  actions:
    - theme: brand
      text: 快速开始
      link: /guide/quickstart
    - theme: alt
      text: GitHub
      link: https://github.com/kongweiguang/Ja
    - theme: alt
      text: Maven Central
      link: https://central.sonatype.com/artifact/io.github.kongweiguang/ja-agent-core
features:
  - icon: ☕
    title: 纯 Java 21，零厂商绑定
    details: 基于 JDK 虚拟线程与开放协议适配器；核心不依赖 Spring、Micrometer 或厂商 AI SDK。
  - icon: ↻
    title: Pi 双层循环与树形会话
    details: 工具循环与用户跟进分层调度；追加式会话树支持分支、恢复和乐观并发控制。
  - icon: ◉
    title: HITL 审批挂起与恢复
    details: 工具执行前完成守卫和参数冻结，等待审批时不产生工具副作用，决策后恢复同一运行。
  - icon: ◎
    title: 强类型结构化输出
    details: JSON Schema 校验、策略选择与有界自纠错，将结果解码为 Java 类型。
  - icon: ⌘
    title: 原生多模态与子任务协作
    details: 图片、PDF、文本附件遵守大小与格式预算；子任务从冻结上下文创建隔离会话。
  - icon: ◇
    title: Spring Boot / Solon 与生产集成
    details: Spring Boot 与 Solon Starter、JDBC、MCP、Skills、Micrometer 与可重连 SSE 均为独立可选模块。
---

<!-- @author kongweiguang -->

## 从这里开始

- [了解 Ja 的设计与模块](./guide/what-is-ja)
- [5 行 Mock 快速运行](./guide/quickstart)
- [Spring Boot 配置与 SSE](./guide/spring-boot)
- [Solon 配置与 SSE](./guide/solon)
- [AI 编程 Skill（SKILL.md）](./guide/ai-skill)
- [上生产前的检查项](./reference/production-guide)

::: tip 版本范围
本网站说明 Ja **v0.3.0**。模块坐标、配置属性和代码片段按该版本源码核对。
:::
