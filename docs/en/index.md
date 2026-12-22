---
layout: home
hero:
  name: Ja 1.0
  text: Minimal pure Java 21 backend AI Agent runtime
  tagline: Pi's dual-loop architecture and append-only tree sessions brought to production Java 21 services—with durable tool ledgers, unified HITL suspension, multi-tenant JDBC, Skills, and sandboxed workspaces.
  image:
    src: /ja-icon.png
    alt: Ja framework icon
  actions:
    - theme: brand
      text: Quickstart
      link: /en/guide/quickstart
    - theme: alt
      text: Architecture
      link: /en/guide/what-is-ja
    - theme: alt
      text: GitHub
      link: https://github.com/kongweiguang/Ja
    - theme: alt
      text: Maven Central
      link: https://central.sonatype.com/artifact/io.github.kongweiguang/ja-agent-core
features:
  - icon: ☕
    title: Pure Java 21, Zero Vendor SDK Lock-in
    details: Built on virtual threads, records, and sealed interfaces. Core modules have zero Spring, Solon, JDBC, or Micrometer dependencies, with native streaming adapters for OpenAI, Anthropic, and Gemini.
  - icon: ↻
    title: 6-Phase RunEngine & Tree Sessions
    details: Pi-style dual loop with Steering and Follow-up queues, append-only tree sessions, zero-copy branching, optimistic CAS, and 3-tier progressive context compaction.
  - icon: 🛡
    title: Durable Tool Ledgers & Crash Recovery
    details: Every tool batch commits ToolIntents atomically before side effects begin. ExecutionFence prevents split-brain execution, with automated recovery and OUTCOME_UNKNOWN reconciliation.
  - icon: ◉
    title: Unified HITL Suspension & Ask User
    details: One SuspensionBatch model handles tool approval, structured ask_user forms, and child-run waits—releasing leases cleanly and resuming across requests or cluster nodes.
  - icon: ◎
    title: Typed Structured Output & Multimodal
    details: Draft 2020-12 JSON Schema validation into Java Records with bounded self-correction, plus native image/PDF attachment validation and tenant-scoped binary persistence.
  - icon: ◈
    title: 7 Optional Extensions & Dual Starters
    details: Compose 10-table JDBC persistence, Streamable HTTP MCP, filesystem/JDBC Skills, pure-JDK Workspace, Docker Sandbox, 30 Micrometer metrics, and Spring Boot / Solon Starters.
---

<!-- @author kongweiguang -->

## Start From Your Goal

| Goal | Recommended Page |
| --- | --- |
| Understand Ja 1.0 architecture, module boundaries & invariants | [Architecture & Philosophy](/en/guide/what-is-ja) |
| Run your first streaming Java 21 agent in 5 minutes | [Quickstart](/en/guide/quickstart) |
| Wire Spring Boot 3.5 or Solon 4.1 with reconnectable SSE | [Spring Boot](/en/guide/spring-boot) · [Solon](/en/guide/solon) |
| Explore 6-phase RunEngine, durable intents, and HITL | [Runtime & Events](/en/core/runtime-and-loop) · [Durability & Recovery](/en/core/durability-and-recovery) |
| Add JDBC, MCP, Skills, Workspace, Docker Sandbox & Metrics | [Extensions Overview](/en/integrations/overview) |
| Write deterministic tests and prepare for production | [Testkit](/en/reference/testing-and-testkit) · [Production Guide](/en/reference/production-guide) |

::: tip Version Scope
This site documents **Ja 1.0.0** (14 reactor projects / 12 library modules). Upgrading from `0.3.x`? See the [Changelog & v1.0 Migration Guide](/en/reference/changelog).
:::
