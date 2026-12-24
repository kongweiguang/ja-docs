---
title: Docker Sandbox (ja-agent-sandbox-docker)
description: Zero-heavy-dependency Docker CLI sandbox with network=none default, DockerSecurityPolicy hardening, ref-counted container reuse, and OUTCOME_UNKNOWN mapping.
---

<!-- @author kongweiguang -->

`ja-agent-sandbox-docker` implements the exact same `WorkspaceProvider` SPI as `ja-agent-workspace`—swap `LocalWorkspaceProvider` for `DockerWorkspaceProvider` and isolate file I/O and command execution inside controlled Docker containers without changing a single line of agent or tool code.

## 1. Dependencies & Quick Setup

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

## 2. `DockerSecurityPolicy` Safe Defaults

Ja 0.3.4 ships hardened **`DockerSecurityPolicy`** defaults:
- **`networkMode = "none"`**: completely disables networking;
- **`--cap-drop=ALL`**: drops all Linux capabilities;
- **`--security-opt=no-new-privileges:true`**: blocks privilege escalation;
- **`--pids-limit=256`**: prevents fork bombs;
- **Bounded `tmpfs`**: mounts size-limited writable `/workspace` `tmpfs` when `readOnlyRootfs` is enabled;
- **Provenance labels**: attaches `ja.namespace` / `ja.owner` labels to simplify orphan container cleanup;
- **Resource limits**: defaults to `cpus = "1"` and `memory = "512m"`.

## 3. Container Reuse, Eviction & `OUTCOME_UNKNOWN`

- **Ref-counted reuse & tainted eviction**: `DockerWorkspaceProvider` locks per session, reference-counts reused containers, reclaims TTL-expired instances, and evicts tainted containers automatically.
- **Clamped timeouts & process kill**: tracks processes via `JA_EXECUTION_KEY` to issue `SIGTERM`/`SIGKILL`; `DockerCommandExecutor` clamps command timeouts.
- **Automatic `ToolOutcomeUnknownException`**: timeouts or Docker daemon disconnects after dispatch throw `ToolOutcomeUnknownException`, routing the run to `OUTCOME_UNKNOWN` operator reconciliation.

:::caution[Clear Security Boundary]
The Docker sandbox isolates only file and command operations submitted through the `Workspace` SPI. Ordinary host-JVM `@JaTool` methods still run in the host process and must be protected by business authorization and `ToolGuardrail`.
:::
