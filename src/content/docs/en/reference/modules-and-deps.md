---
title: Modules & Dependencies
description: Complete matrix of all 14 Maven reactor projects (12 library modules), versions, and Enforcer rules.
---

<!-- @author kongweiguang -->

Import `io.github.kongweiguang:ja-bom:1.0.0` in `<dependencyManagement>` to align versions without polluting Spring/Jackson BOMs.

| Group | Artifact | Root Package |
| --- | --- | --- |
| POM | `ja-parent`, `ja-bom` | — |
| Core | `ja-ai`, `ja-agent-core` | `ja.ai`, `ja.agent` |
| Extensions | `ja-agent-store-jdbc`, `ja-agent-mcp`, `ja-agent-skills`, `ja-agent-skills-jdbc`, `ja-agent-workspace`, `ja-agent-sandbox-docker`, `ja-agent-observability` | `ja.agent.<name>` |
| Starters | `ja-agent-spring-boot-starter`, `ja-agent-solon-starter` | `ja.agent.spring`, `ja.agent.solon` |
| Test | `ja-agent-testkit` | `ja.agent.testkit` |

**Baseline**: Java 21 (`-parameters`), OkHttp `4.12.0`, Jackson `2.19.4`, NetworkNT `1.5.9`, SLF4J `2.0.17`, Spring Boot `3.5.14`, Solon `4.1.1`. Maven Enforcer bans `tools.jackson.core:*`, `com.openai:*`, and `com.anthropic:*`.
