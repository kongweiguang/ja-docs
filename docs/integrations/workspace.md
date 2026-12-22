<!-- @author kongweiguang -->

# 本地工作区（`ja-agent-workspace`）

当你的 Agent 需要读取项目资料、生成报告文件、整理数据或运行受控命令时，直接让工具操作宿主任意 `java.nio.file.Path` 极易引入路径穿越（`../../etc/passwd`）、符号链接逃逸和租户文件串读风险。

`ja-agent-workspace` 是一个**纯 JDK、零额外外部依赖**的可选扩展模块（仅依赖 `ja-agent-core`），它在不向 `ToolCallContext` 泄漏任何文件系统/容器耦合的前提下，提供了最小 **3+1 运行环境 SPI**、安全的本地受限目录实现以及开箱即用的 5 个标准工具。

## 1. 架构理念：3+1 最小 SPI 与运行环境解耦

Ja 区分三种运行模式，互不污染核心：
1. **进程内直连（Direct）**：常规业务 `@JaTool` / `AgentTool` 直接跑在宿主 JVM 内，无需包装。
2. **本地受限目录（`ja-agent-workspace`）**：受 `LocalPathPolicy` 严格限制的文件读写（默认关闭命令执行）。
3. **容器沙箱（`ja-agent-sandbox-docker`）**：实现同一套 `WorkspaceProvider` SPI，只需替换 Provider 即可把全部文件与命令无缝迁入 Docker 隔离容器，业务 Agent 与工具代码一行不改！

### 3+1 核心接口

| 接口 | 职责 | 关键方法 |
| --- | --- | --- |
| `WorkspaceProvider` | 按上下文获取/复用工作区，并提供策略与环境指纹 | `acquire(ToolCallContext, CancellationToken)`、`policy()`、`policyFingerprint()`、`environmentFingerprint(ctx)` |
| `Workspace` | 单次会话或调用的工作区句柄（`AutoCloseable`） | `id()`、`files()`、`Optional<CommandExecutor> commands()`、`close()` |
| `WorkspaceFiles` | 纯逻辑相对路径文件操作（**不暴露宿主 `Path`**） | `list`、`read`、`write`、`delete`、`stat` |
| `CommandExecutor`（可选） | 无 Shell 的 `argv` 参数向量命令执行 | `execute(CommandRequest(argv, workingDirectory, timeout, executionKey), cancellation)` |

## 2. 引入依赖与快速装配

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-workspace</artifactId>
  <version>1.0.0</version>
</dependency>
```

```java
import io.github.kongweiguang.ja.agent.AgentRuntime;
import io.github.kongweiguang.ja.agent.Ja;
import io.github.kongweiguang.ja.agent.extension.ResourceOwnership;
import io.github.kongweiguang.ja.agent.workspace.WorkspaceExtension;
import io.github.kongweiguang.ja.agent.workspace.WorkspacePolicy;
import io.github.kongweiguang.ja.agent.workspace.local.LocalWorkspaceProvider;
import java.nio.file.Path;

// 1. 创建按 SessionKey SHA-256 隔离的本地工作区（默认禁止命令执行）
LocalWorkspaceProvider provider = LocalWorkspaceProvider.sandboxed(
        Path.of(".ja-workspaces"),
        WorkspacePolicy.defaults());

// 2. 通过 WorkspaceExtension(provider) 挂载（策略唯一来源为 provider.policy()）
try (AgentRuntime runtime = Ja.agent()
        .model(model)
        .extension(new WorkspaceExtension(provider, ResourceOwnership.OWNED))
        .build()) {
    // Agent 现在可以使用 list_files / read_file / write_file / delete_file 四个安全工具！
}
```

## 3. `LocalPathPolicy` 双模式与路径防逃逸

`LocalWorkspaceProvider` 提供两种路径约束模式，根据你的隔离需求选择：

| 模式 | 工厂方法 | 目录隔离策略 | 典型场景 |
| --- | --- | --- | --- |
| **`SANDBOXED`**（推荐） | `LocalWorkspaceProvider.sandboxed(rootDir, policy)` | 每个 `SessionKey(tenantId, userId, sessionId)` 自动映射到 `<rootDir>/<sha256(len:tenant\|len:user\|len:session)>` 独立子目录；**禁止一切绝对路径、Windows 盘符与 UNC 路径** | 多用户/多租户文档分析、报告生成，严格按会话隔离 |
| **`ROOTED`** | `LocalWorkspaceProvider.rooted(List.of(dirA, dirB), policy)` | 显式声明允许访问的规范根目录白名单（相对路径默认相对于首个根目录）；**所有会话共享白名单根目录** | 单租户代码仓库助手、受控共享资料库 |

### 内置纵深安全防护

两种模式均内置以下强制防线：
- 拒绝 NUL 字节、Windows 设备命名空间前缀（`//?/`、`//./`）、`..` 父目录穿越与 NTFS 备用数据流（ADS）冒号；
- 逐段前缀调用 `toRealPath()` 校验，彻底拦截 POSIX 符号链接（symlink）和 Windows NTFS Junction 指向根目录之外的逃逸（悬空链接默认 fail-closed 拒绝）；
- 写入文件采用原子临时文件替换语义，读取与列目录严格遵守字节/条目上限。

## 4. `WorkspacePolicy` 配置参数

| 字段 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `maxReadBytes` | `long` | `1 MiB`（`1,048,576`） | 单次 `read_file` 最大读取字节数 |
| `maxWriteBytes` | `long` | `1 MiB`（`1,048,576`） | 单次 `write_file` 最大写入字节数 |
| `maxListEntries` | `int` | `500` | 单次 `list_files` 最多返回条目数 |
| `allowCommands` | `boolean` | **`false`** | 是否注册并开放 `execute_command` 工具 |
| `commandTimeout` | `Duration` | `30s` | 单次命令执行超时时间 |
| `maxCommandOutputBytes` | `int` | `256 KiB`（`262,144`） | 命令 stdout/stderr 输出截断上限 |

## 5. `WorkspaceExtension` 注册的 5 个标准工具

`WorkspaceExtension(provider)` 始终以 `provider.policy()` 作为唯一策略源，无条件注册 4 个文件工具；仅当 `policy.allowCommands() == true` 时额外注册 `execute_command`：

| 工具名 | 作用 | `readOnly` | `concurrencySafe` | `prunable` | `requiresApproval` | `ReplayPolicy` | 环境指纹防漂移 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `list_files` | 列出目录下文件与子目录 | `true` | `true` | `true` | `false` | `SAFE` | `provider.policyFingerprint()` |
| `read_file` | 读取指定逻辑路径文件内容 | `true` | `true` | **`false`** | `false` | `SAFE` | `provider.policyFingerprint()` |
| `write_file` | 创建或覆盖写入文件 | `false` | `false` | `true` | **`true`** | **`NEVER`** | `provider.policyFingerprint()` |
| `delete_file` | 删除文件 | `false` | `false` | `true` | **`true`** | **`NEVER`** | `provider.policyFingerprint()` |
| `execute_command` | 执行 `argv` 向量命令（需开启） | `false` | `false` | `true` | **`true`** | **`NEVER`** | `provider.policyFingerprint()` |

- 所有写、删、执行操作天然接入 **HITL `SuspensionBatch` 审批**，且均将 `provider.policyFingerprint()` 纳入工具指纹：如果审批挂起期间管理员修改了根目录或策略配置，恢复执行时会自动检测指纹漂移并拒绝执行。
- 当 `execute_command` 超时（`CommandResult.timedOut() == true`）时，会主动抛出 **`ToolOutcomeUnknownException`**，把该调用送入 `OUTCOME_UNKNOWN` 人工核对流程而非当成普通报错重试。

::: warning 本地命令执行安全警示
`LocalWorkspaceProvider` 默认将 `allowCommands` 关闭（`workspace.commands()` 返回 `Optional.empty()`）。如果你显式开启 `WorkspacePolicy.builder().allowCommands(true).build()`，底层使用宿主 JVM 的 `ProcessBuilder` 执行命令，**不具备操作系统级容器/网络/文件系统沙箱隔离**！面向不可信用户输入或生产多租户代码执行，请务必改用 [Docker 容器沙箱（`ja-agent-sandbox-docker`）](/integrations/docker-sandbox)。
:::
