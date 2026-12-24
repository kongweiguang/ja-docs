---
title: 本地工作区（ja-agent-workspace）
description: 纯 JDK 最小 3+1 Workspace SPI、SANDBOXED/ROOTED 本地受限目录、maxScannedEntries 扫描预算与 5 个标准工具。
---

<!-- @author kongweiguang -->

`ja-agent-workspace` 是一个**纯 JDK、零额外外部依赖**的可选扩展模块（仅依赖 `ja-agent-core`），提供最小 **3+1 运行环境 SPI**（`WorkspaceProvider` / `Workspace` / `WorkspaceFiles` + 可选 `CommandExecutor`）、安全的本地受限目录实现与开箱即用的 5 个标准工具。

## 1. 引入依赖与快速装配

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-workspace</artifactId>
  <version>1.0.0</version>
</dependency>
```

```java
import io.github.kongweiguang.ja.agent.workspace.WorkspaceExtension;
import io.github.kongweiguang.ja.agent.workspace.WorkspacePolicy;
import io.github.kongweiguang.ja.agent.workspace.local.LocalWorkspaceProvider;
import java.nio.file.Path;

// 单一策略源：WorkspaceExtension(provider) 直接读取 provider.policy()
var provider = LocalWorkspaceProvider.sandboxed(Path.of(".ja-workspaces"), WorkspacePolicy.defaults());
WorkspaceExtension workspaceExt = new WorkspaceExtension(provider);
```

## 2. 双模式与纵深安全防线

| 模式 | 工厂方法 | 目录隔离 |
| --- | --- | --- |
| **`SANDBOXED`**（推荐） | `LocalWorkspaceProvider.sandboxed(rootDir, policy)` | 按 `SessionKey` SHA-256 独立子目录隔离，禁止一切绝对路径/盘符/UNC |
| **`ROOTED`** | `LocalWorkspaceProvider.rooted(List.of(dirA), policy)` | 所有会话共享显式白名单根目录 |

强制防线：拒绝 NUL、`//?/`、`..`、NTFS ADS，逐段 `toRealPath()` 拦截 symlink/Junction 逃逸，原子临时文件写入。

## 3. `WorkspacePolicy` 配置参数

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `maxReadBytes` / `maxWriteBytes` | `1 MiB` | 单次读写字节上限 |
| `maxListEntries` | `500` | 单次 `list_files` 最大返回条目数 |
| **`maxScannedEntries`** | **`10_000`** (`DEFAULT_MAX_SCANNED_ENTRIES`) | 目录扫描总预算，防巨型目录遍历 DoS |
| `allowCommands` | **`false`** | 默认关闭本地命令执行 |
| `commandTimeout` | `30s` | 命令执行超时（`LocalCommandExecutor` 自动钳制） |
| `maxCommandOutputBytes` | `256 KiB` | stdout/stderr 输出截断上限 |

## 4. 注册的标准工具

`list_files`（只读/并发/`SAFE`）、`read_file`（只读/并发/`SAFE`/`prunable=false`）、`write_file`（`requiresApproval=true`/`NEVER`）、`delete_file`（`requiresApproval=true`/`NEVER`）、以及仅在 `allowCommands=true` 时注册的 `execute_command`（`requiresApproval=true`/`NEVER`，超时抛 `ToolOutcomeUnknownException`）。全部工具将 `provider.policyFingerprint()` 纳入指纹防审批漂移。

:::caution[安全警示]
面向不可信用户输入或生产多租户代码执行，请勿开启 `LocalWorkspaceProvider` 的 `allowCommands=true`，务必改用 [Docker 容器沙箱](/integrations/docker-sandbox)。
:::
