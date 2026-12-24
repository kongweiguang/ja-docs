---
title: Workspace Extension (ja-agent-workspace)
description: Pure-JDK minimal 3+1 Workspace SPI, SANDBOXED/ROOTED local directories, maxScannedEntries scan budget, and 5 standard tools.
---

<!-- @author kongweiguang -->

`ja-agent-workspace` is a **pure-JDK, zero-extra-dependency** extension module (depends only on `ja-agent-core`), offering the minimal **3+1 execution environment SPI** (`WorkspaceProvider` / `Workspace` / `WorkspaceFiles` + optional `CommandExecutor`), safe local directory containment, and 5 ready-to-use standard tools.

## 1. Dependencies & Quick Setup

```xml
<dependency>
  <groupId>io.github.kongweiguang</groupId>
  <artifactId>ja-agent-workspace</artifactId>
  <version>0.3.4</version>
</dependency>
```

```java
import io.github.kongweiguang.ja.agent.workspace.WorkspaceExtension;
import io.github.kongweiguang.ja.agent.workspace.WorkspacePolicy;
import io.github.kongweiguang.ja.agent.workspace.local.LocalWorkspaceProvider;
import java.nio.file.Path;

// Single policy source: WorkspaceExtension(provider) reads provider.policy() directly
var provider = LocalWorkspaceProvider.sandboxed(Path.of(".ja-workspaces"), WorkspacePolicy.defaults());
WorkspaceExtension workspaceExt = new WorkspaceExtension(provider);
```

## 2. Two Modes & Defense in Depth

| Mode | Factory | Directory Isolation |
| --- | --- | --- |
| **`SANDBOXED`** (recommended) | `LocalWorkspaceProvider.sandboxed(rootDir, policy)` | SHA-256 `SessionKey` isolated subdir; blocks all absolute paths, drive letters, and UNC paths |
| **`ROOTED`** | `LocalWorkspaceProvider.rooted(List.of(dirA), policy)` | All sessions share an explicit allowlisted root directory |

Mandatory defenses: rejects NUL, `//?/`, `..`, and NTFS ADS; walks segments with `toRealPath()` to block symlink/junction escapes; writes via atomic temp files.

## 3. `WorkspacePolicy` Options

| Field | Default | Description |
| --- | --- | --- |
| `maxReadBytes` / `maxWriteBytes` | `1 MiB` | Max bytes per read/write |
| `maxListEntries` | `500` | Max entries returned by `list_files` |
| **`maxScannedEntries`** | **`10_000`** (`DEFAULT_MAX_SCANNED_ENTRIES`) | Total scan budget preventing giant-directory DoS |
| `allowCommands` | **`false`** | Local command execution disabled by default |
| `commandTimeout` | `30s` | Command timeout (clamped by `LocalCommandExecutor`) |
| `maxCommandOutputBytes` | `256 KiB` | stdout/stderr truncation cap |

## 4. Standard Registered Tools

`list_files` (read-only/parallel/`SAFE`), `read_file` (read-only/parallel/`SAFE`/`prunable=false`), `write_file` (`requiresApproval=true`/`NEVER`), `delete_file` (`requiresApproval=true`/`NEVER`), and `execute_command` (registered only when `allowCommands=true`; `requiresApproval=true`/`NEVER`, throws `ToolOutcomeUnknownException` on timeout). All tools include `provider.policyFingerprint()` in their fingerprint to detect approval drift.

:::caution[Security Warning]
For untrusted user input or multi-tenant production code execution, never enable `allowCommands=true` on `LocalWorkspaceProvider`—use [Docker Sandbox](/en/integrations/docker-sandbox) instead.
:::
