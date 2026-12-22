<!-- @author kongweiguang -->

# Docker 容器沙箱（`ja-agent-sandbox-docker`）

当你的 Agent 需要运行用户提供的脚本、编译代码或执行 shell 工具链时，宿主机 `ProcessBuilder` 存在严重的逃逸和破坏风险。`ja-agent-sandbox-docker` 实现了与 `ja-agent-workspace` 完全相同的 `WorkspaceProvider` SPI——只需把 `LocalWorkspaceProvider` 替换为 `DockerWorkspaceProvider`，**Agent 代码与工具集无需改动一行**，即可把文件操作与命令执行全部隔离到受控 Docker 容器内。

设计亮点：
- **零重依赖 Docker Java SDK**：直接通过抽象的 `DockerCliRunner`（默认 `ProcessDockerCliRunner`）调用本机 `docker` CLI，不引入数十 MB 的 Netty / Jersey / Docker-Java 依赖冲突；
- **默认安全收敛**：默认 **`networkMode = "none"`**（彻底断网）、CPU 限额 `1` 核、内存限额 `512m`、支持只读根文件系统 `--read-only + tmpfs`；
- **防参数注入与防路径逃逸**：所有 CLI 参数禁止以 `'-'` 开头或含 NUL；所有文件操作通过位置参数 POSIX 脚本 + 容器内 `readlink -f` 双重校验，写入先落同目录 `mktemp` 校验字节数后再原子 `mv -f`；
- **无 Shell 命令执行与 `OUTCOME_UNKNOWN` 闭环**：直接 `docker exec -w <dir> <container> <argv...>` 执行，超时或 Docker Daemon 断连时精准抛出 `ToolOutcomeUnknownException`。

## 1. 引入依赖与快速装配

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-sandbox-docker</artifactId>
  <version>1.0.0</version>
</dependency>
```

> 运行前置条件：宿主机需安装并启动 Docker Daemon（或可访问的 `docker` CLI 二进制）。

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.extension.ResourceOwnership;
import io.github.kongweiguang.ja.agent.sandbox.docker.DockerSandboxOptions;
import io.github.kongweiguang.ja.agent.sandbox.docker.DockerWorkspaceProvider;
import io.github.kongweiguang.ja.agent.workspace.WorkspaceExtension;
import io.github.kongweiguang.ja.agent.workspace.WorkspacePolicy;
import java.time.Duration;

DockerSandboxOptions options = DockerSandboxOptions.builder("python:3.12-alpine")
        .workspaceDir("/workspace")
        .networkMode("none")                      // 默认即禁网
        .cpus("1")                                // 限制 1 核 CPU
        .memory("512m")                           // 限制 512 MiB 内存
        .readOnlyRootfs(true)                     // 根文件系统只读，仅 /workspace 挂载可写 tmpfs
        .reuseContainer(true)                     // 同一 SessionKey 复用容器，provider.close() 时统一清理
        .putEnv("PYTHONUNBUFFERED", "1")
        .policy(WorkspacePolicy.builder()
                .allowCommands(true)
                .commandTimeout(Duration.ofSeconds(45))
                .build())
        .build();

DockerWorkspaceProvider provider = new DockerWorkspaceProvider(options);

try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(new WorkspaceExtension(provider, ResourceOwnership.OWNED))
        .build()) {
    // 模型现在可以在隔离容器中调用 list_files / read_file / write_file / delete_file / execute_command！
}
```

## 2. `DockerSandboxOptions` 全部 12 项配置参考

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `image` | `String` | **必填** | 目标 Docker 镜像名（如 `alpine:3.20`、`python:3.12-alpine`） |
| `dockerBinary` | `String` | `"docker"` | Docker CLI 可执行文件路径 |
| `workspaceDir` | `String` | `"/workspace"` | 容器内工作目录（必须为规范化非根 POSIX 绝对路径） |
| `networkMode` | `String` | `"none"` | Docker 网络模式，默认彻底禁用网络 |
| `cpus` | `String` | `"1"` | `--cpus` 核数限制（正小数） |
| `memory` | `String` | `"512m"` | `--memory` 内存限制（支持 `b/k/m/g`） |
| `readOnlyRootfs` | `boolean` | `false` | 设为 `true` 时附加 `--read-only --tmpfs <workspaceDir>:rw,nosuid,nodev` |
| `reuseContainer` | `boolean` | `true` | `true`：同会话复用容器直至 `provider.close()`；`false`：每次 `Workspace` 用完即销毁 |
| `containerPrefix` | `String` | `"ja-sandbox-"` | 托管容器名前缀（自动附带实例 ID 与 `SessionKey` SHA-256 哈希） |
| `containerUser` | `String` | `null` | 可选 `--user`（如 `"1000:1000"`，推荐生产使用非 root 用户） |
| `env` | `Map<String, String>` | `Map.of()` | 注入容器的环境变量（键名严格校验 `[A-Za-z_][A-Za-z0-9_]*`） |
| `policy` | `WorkspacePolicy` | **`allowCommands=true`** 其余同默认 | 工作区读写大小与命令超时策略（注意：Docker 沙箱中命令执行默认开启，命令与 CLI 超时均取自 `policy.commandTimeout()`） |

::: tip 指纹防漂移与容器标签追踪
- 所有托管容器均打上标签 `ja.managed=true`、`ja.owner=<instanceId>`、`ja.session.hash=<hash>`，便于运维排查或兜底清理孤儿容器。
- `DockerWorkspaceProvider.policyFingerprint()` 会对全部 12 项配置与 `WorkspacePolicy` 计算 SHA-256 摘要并纳入工具指纹；审批挂起期间如果修改了镜像、网络或只读配置，恢复执行时会自动拒绝。
:::

## 3. 取消终止、断连与 `OUTCOME_UNKNOWN` 映射

在远程或容器环境里，命令超时或 Docker Daemon 断连并不等于命令“没生效”——它可能已经在容器里改写了文件或跑了一半。`ja-agent-sandbox-docker` 与核心持久化状态机深度联动：

1. **进程级精准终止**：每次执行命令时注入唯一环境变量 `JA_EXECUTION_KEY=<executionKey>`。收到 `CancellationToken` 取消或超时后，执行器在容器内扫描 `/proc/[0-9]*/environ` 精准定位对应进程发送 `SIGTERM`（1 秒后升级 `SIGKILL`），不误杀容器主进程。
2. **执行状态探查**：`DockerCommandExecutor.lookupExecution(executionKey)` 可查询指定 `executionKey` 当前处于 `RUNNING` 还是 `UNKNOWN`。
3. **自动映射 `ToolOutcomeUnknownException`**：
   - `DockerCommandExecutor` 在命令超时、Docker Daemon 断连（`exitCode == -1` 或 `125` 伴随 daemon/reset/EOF/deadline 错误）或底层 I/O 异常时抛出 `ToolOutcomeUnknownException`；
   - `DockerWorkspaceFiles` 在 `write` / `delete` 写操作发生派发后超时、Daemon 断连或 stdin 写入异常但进程返回 0 时同样抛出 `ToolOutcomeUnknownException`；
   - 运行时收到该异常后会将意图记为 `OUTCOME_UNKNOWN` 并暂停运行，由运维或对账流程调用 `session.resolveUnknownOutcome(...)` 确认结果，详见 [持久化状态机与崩溃恢复](/core/durability-and-recovery)。

## 4. 明确的安全边界

::: warning Docker 沙箱只隔离 `Workspace` 工具，不搬迁宿主 JVM `@JaTool`
`ja-agent-sandbox-docker` 严格隔离通过 `Workspace` SPI 提交的文件读写（`list_files` / `read_file` / `write_file` / `delete_file`）和命令执行（`execute_command`）。你注册在宿主 Spring / Solon 应用中的普通 Java `@JaTool` 方法依然运行在宿主 JVM 内，其数据权限与租户隔离仍由你的业务代码和 `ToolGuardrail` 负责。
:::
