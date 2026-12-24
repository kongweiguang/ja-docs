---
title: Docker Sandbox
description: CLI-backed Docker sandbox implementing WorkspaceProvider with DockerSecurityPolicy, ref-counted reuse, and OUTCOME_UNKNOWN mapping.
---

<!-- @author kongweiguang -->

```java
var docker = new DockerWorkspaceProvider(DockerSandboxOptions.builder("alpine:3.20").build());
WorkspaceExtension dockerExt = new WorkspaceExtension(docker);
```

- **`DockerSecurityPolicy` defaults**: `network=none`, `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--pids-limit=256`, bounded `tmpfs` when `readOnlyRootfs=true`, `ja.namespace` / `ja.owner` labels, `cpus=1`, `memory=512m`.
- **Lifecycle**: Per-session locking, ref-counted reusable containers, TTL expiry, tainted-container eviction, clamped command timeouts, and `ToolOutcomeUnknownException` mapping on post-dispatch timeouts or daemon disconnects.
