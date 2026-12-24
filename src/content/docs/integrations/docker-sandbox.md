---
title: Docker 容器沙箱（ja-agent-sandbox-docker）
description: 零重依赖 Docker CLI 隔离沙箱，默认 network=none、DockerSecurityPolicy 加固、引用计数复用容器与 OUTCOME_UNKNOWN 映射。
---

<!-- @author kongweiguang -->

`ja-agent-sandbox-docker` 实现与 `ja-agent-workspace` 完全相同的 `WorkspaceProvider` SPI——只需把 `LocalWorkspaceProvider` 替换为 `DockerWorkspaceProvider`，业务 Agent 与工具代码一行不改，即可将文件读写与命令执行完全隔离到受控 Docker 容器内。

## 1. 引入依赖与快速装配

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-sandbox-docker</artifactId>
  <version>0.3.4</version>
</dependency>
```

```java
import io.github.kongweiguang.ja.agent.sandbox.docker.DockerSandboxOptions;
import io.github.kongweiguang.ja.agent.sandbox.docker.DockerWorkspaceProvider;
import io.github.kongweiguang.ja.agent.workspace.WorkspaceExtension;

var docker = new DockerWorkspaceProvider(
        DockerSandboxOptions.builder("alpine:3.20").build());
WorkspaceExtension dockerExt = new WorkspaceExtension(docker);
```

## 2. `DockerSecurityPolicy` 安全默认值

Ja 0.3.4 内置强化后的 **`DockerSecurityPolicy`** 默认配置：
- **`networkMode = "none"`**：彻底禁网；
- **`--cap-drop=ALL`**：丢弃全部 Linux Capabilities；
- **`--security-opt=no-new-privileges:true`**：禁止提权；
- **`--pids-limit=256`**：防止 fork 炸弹；
- **有界 `tmpfs`**：启用 `readOnlyRootfs` 时挂载大小受限的可写 `/workspace` `tmpfs`；
- **溯源标签**：自动附带 `ja.namespace` / `ja.owner` 标签便于清理孤儿容器；
- **资源限额**：默认 `cpus = "1"`、`memory = "512m"`。

## 3. 容器复用、驱逐与 `OUTCOME_UNKNOWN`

- **引用计数复用与污染驱逐**：`DockerWorkspaceProvider` 对复用容器实施按会话加锁、引用计数、TTL 过期回收及污染容器自动驱逐。
- **命令超时钳制与进程级终止**：通过 `JA_EXECUTION_KEY` 定位容器内目标进程发送 `SIGTERM`/`SIGKILL`；`DockerCommandExecutor` 自动钳制命令超时。
- **自动映射 `ToolOutcomeUnknownException`**：派发后发生超时或 Docker Daemon 断连时精准抛出 `ToolOutcomeUnknownException`，将运行送入 `OUTCOME_UNKNOWN` 人工核对流程。

:::caution[明确的安全边界]
Docker 沙箱仅隔离通过 `Workspace` SPI 提交的文件与命令工具；宿主 JVM 中的常规 `@JaTool` 方法仍运行在宿主进程内，其租户权限由业务代码与 `ToolGuardrail` 保障。
:::
