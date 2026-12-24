---
title: Workspace Extension
description: Pure-JDK Workspace SPI, SANDBOXED/ROOTED LocalWorkspaceProvider, maxScannedEntries budget, and 5 approval-aware tools.
---

<!-- @author kongweiguang -->

```java
var workspace = LocalWorkspaceProvider.sandboxed(Path.of(".ja-workspaces"), WorkspacePolicy.defaults());
WorkspaceExtension workspaceExt = new WorkspaceExtension(workspace); // reads provider.policy()
```

- **Modes**: `SANDBOXED` (SHA-256 `SessionKey` isolation; no absolute paths) or `ROOTED` (explicit directory allowlist).
- **Defaults**: `maxReadBytes = 1 MiB`, `maxWriteBytes = 1 MiB`, `maxListEntries = 500`, **`maxScannedEntries = 10_000`**, `allowCommands = false`.
- **Tools**: `list_files`, `read_file` (`prunable=false`), `write_file` (approval/`NEVER`), `delete_file` (approval/`NEVER`), and optional `execute_command` (approval/`NEVER`).
