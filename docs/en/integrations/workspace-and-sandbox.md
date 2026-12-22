<!-- @author kongweiguang -->

# Workspace & Docker Sandbox

## Local Workspace (`ja-agent-workspace`)

A pure-JDK extension exposing the minimal 3+1 SPI (`WorkspaceProvider`, `Workspace`, `WorkspaceFiles`, optional `CommandExecutor`) and `WorkspaceExtension(provider)` (always reading policy from `provider.policy()`).

- **`LocalWorkspaceProvider.sandboxed(rootDir, policy)`**: Partitions each `SessionKey` under `<rootDir>/<sha256>`, blocking absolute paths, `..`, NTFS ADS, and symlink/junction escape.
- **`LocalWorkspaceProvider.rooted(allowedRoots, policy)`**: Whitelisted shared roots without per-session partitioning.
- **Registered tools**: `list_files` & `read_file` (`readOnly=true, ReplayPolicy.SAFE`, `read_file` has `prunable=false`); `write_file`, `delete_file`, and optional `execute_command` (`requiresApproval=true, ReplayPolicy.NEVER`). All tools include `provider.policyFingerprint()` in `environmentFingerprint()`.
- **Local commands are disabled by default** (`allowCommands = false`). Enabling local commands uses host `ProcessBuilder` with no OS sandbox isolation.

## Docker Sandbox (`ja-agent-sandbox-docker`)

Swap `LocalWorkspaceProvider` for `DockerWorkspaceProvider` with zero changes to Agent or tool wiring:

```java
var options = DockerSandboxOptions.builder("python:3.12-alpine")
        .networkMode("none")          // default: disabled network
        .cpus("1")
        .memory("512m")
        .readOnlyRootfs(true)
        .reuseContainer(true)
        .build();
var provider = new DockerWorkspaceProvider(options);
var ext = new WorkspaceExtension(provider, ResourceOwnership.OWNED);
```

- Zero heavy Docker Java SDK dependency (uses `DockerCliRunner` over `docker` CLI).
- Commands are enabled by default inside the container (`policy.allowCommands() == true`), run without an implicit shell, and map timeouts / daemon disconnects to `ToolOutcomeUnknownException`.
- **Boundary**: Docker isolates only `Workspace` files and commands—never host JVM `@JaTool` methods.
