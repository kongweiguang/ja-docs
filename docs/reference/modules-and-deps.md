<!-- @author kongweiguang -->

# 模块矩阵与依赖基线

所有 Ja artifacts 的 groupId 为 `io.github.kongweiguang`，当前版本 `0.3.1`。按需引入模块；Spring、Solon、Micrometer 和 MCP 不会被纯 Java core 强制带入。

| Artifact | Maven 坐标 | 依赖方向 / 用途 |
| --- | --- | --- |
| `ja-ai` | `io.github.kongweiguang:ja-ai:0.3.1` | 模型协议、JSON、消息、附件、HTTP 和 EventStream |
| `ja-agent-core` | `io.github.kongweiguang:ja-agent-core:0.3.1` | Agent runtime；依赖 `ja-ai` |
| `ja-agent-mcp` | `io.github.kongweiguang:ja-agent-mcp:0.3.1` | MCP Streamable HTTP 扩展；接入 core |
| `ja-agent-store-jdbc` | `io.github.kongweiguang:ja-agent-store-jdbc:0.3.1` | JDBC session / approval store；接入 core |
| `ja-agent-skills` | `io.github.kongweiguang:ja-agent-skills:0.3.1` | `SKILL.md` catalog extension；接入 core |
| `ja-agent-observability` | `io.github.kongweiguang:ja-agent-observability:0.3.1` | Micrometer middleware；接入 core |
| `ja-agent-spring-boot-starter` | `io.github.kongweiguang:ja-agent-spring-boot-starter:0.3.1` | Boot 自动配置、工具 bean 扫描、SSE 与可选扩展 wiring |
| `ja-agent-solon-starter` | `io.github.kongweiguang:ja-agent-solon-starter:0.3.1` | Solon `4.1.1` SPI 插件自动配置、显式 `Props` 绑定、工具扫描与可选 `solon-web-sse` SSE 桥 |

## Parent POM 管理版本

| 依赖 / 插件基线 | 版本 |
| --- | --- |
| Java compiler release | 21 |
| Spring Boot BOM | 3.5.14 |
| Solon / Solon Web SSE | 4.1.1 |
| Jackson BOM | 2.19.4 |
| JUnit BOM | 5.12.2 |
| SLF4J API | 2.0.17 |
| NetworkNT JSON Schema Validator | 1.5.9 |
| H2 | 2.3.232 |
| OkHttp / OkHttp SSE | 4.12.0 |
| Maven Compiler Plugin | 3.13.0 |
| Maven Surefire / Failsafe | 3.5.2 |
| Maven Checkstyle Plugin | 3.6.0 |
| SpotBugs Maven Plugin | 4.8.6.6 |

## Enforcer 边界

Parent POM 要求 Java 21 或更高，并对传递依赖执行禁止规则：

- 禁止 `tools.jackson.core:*`，保持 Jackson 2 类型一致。
- 禁止 `com.openai:*` 与 `com.anthropic:*` 厂商模型 SDK；Ja 自己维护协议 adapter。

非核心库版本由已导入的 Spring Boot BOM 管理。服务使用 dependency management / BOM 固定 Ja 全部模块为同一发布版本。

[Ja 是什么](/guide/what-is-ja) · [变更日志](/reference/changelog)
