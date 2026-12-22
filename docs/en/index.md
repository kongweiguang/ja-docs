---
layout: home
hero:
  name: Ja 0.3.1
  text: A minimal Java 21 Agent runtime
  tagline: Pi-inspired dual loops and an explicit state model for backend services that need tenant isolation, recovery, and control.
  image:
    src: /ja-icon.png
    alt: Ja framework icon
  actions:
    - theme: brand
      text: Quickstart
      link: /en/guide/quickstart
    - theme: alt
      text: GitHub
      link: https://github.com/kongweiguang/Ja
    - theme: alt
      text: Maven Central
      link: https://central.sonatype.com/artifact/io.github.kongweiguang/ja-agent-core
features:
  - icon: ☕
    title: Pure Java 21
    details: No vendor AI SDKs in the core. Open protocol adapters, records, and virtual threads.
  - icon: ↻
    title: Dual loop and session tree
    details: Separate tool and follow-up scheduling, append-only history, branching, and CAS writes.
  - icon: ◉
    title: Human approval
    details: Freeze tool arguments before execution, suspend without side effects, and resume the same run.
  - icon: ◎
    title: Typed structured output
    details: Validate JSON Schema, select a provider strategy, and decode into Java types.
  - icon: ⌘
    title: Multimodal and sub-runs
    details: Budget images and documents; delegate child tasks from a frozen context seed.
  - icon: ◇
    title: Production integrations
    details: Optional Spring Boot, Solon, JDBC, MCP, Skills, Micrometer, and reconnectable SSE modules.
---

<!-- @author kongweiguang -->

## Start here

- [What is Ja?](./guide/what-is-ja)
- [Run the zero-credential Mock quickstart](./guide/quickstart)
- [Configure Spring Boot and SSE](./guide/spring-boot)
- [Configure Solon and SSE](./guide/solon)
- [AI Coding Skill (SKILL.md)](./guide/ai-skill)
- [Prepare for production](./reference/production-guide)

::: tip Version scope
This site documents Ja **v0.3.1**. Coordinates, configuration properties, and snippets are checked against that release.
:::
