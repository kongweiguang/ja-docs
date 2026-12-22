<!-- @author kongweiguang -->

# Structured Output, Multimodal & Sub-runs

## Typed Structured Output (`OutputContracts`)

```java
import io.github.kongweiguang.ja.agent.output.OutputContract;
import io.github.kongweiguang.ja.agent.output.OutputContracts;
import io.github.kongweiguang.ja.ai.model.UserMessage;

public record IncidentReport(String severity, String summary) {}

OutputContract<IncidentReport> contract =
        OutputContracts.forRecord("incident_report_v1", IncidentReport.class);

var run = session.promptStructured(UserMessage.text("Analyze the payment timeout."), contract);
IncidentReport report = run.result().toCompletableFuture().join().value();
```

- Supports `OutputStrategyMode.AUTO` (default), `NATIVE_JSON_SCHEMA`, and `TOOL_FALLBACK` (`ja_submit_output`).
- Runs a 5-step validation pipeline (strict JSON → object root → NetworkNT Draft 2020-12 → strict Jackson decode → canonical JSON) with bounded self-correction (`maxCorrectionAttempts`, default `2`, range `0..5`).

## Multimodal Attachments

Pass `ImageContent` (`png/jpeg/webp/gif`) and `DocumentContent` (`pdf/plain/markdown/csv/json`) in `UserMessage`. `AttachmentPolicy` enforces MIME + magic-byte validation and 4 budgets (`10 MiB`/file, `25 MiB`/request, `8`/message, `16`/request) intersected with `ModelCapabilities`, persisting binaries out-of-line with SHA-256 verification.

## Sub-runs (Subtask Collaboration)

- **Programmatic**: `session.spawnChild(parentRunId, ChildRunRequest.isolated("..."))` and `session.waitForChildren(...)`.
- **Model-driven**: `.enableSubtaskTool(true)` registers `delegate_subtask`, `get_subtask_result`, `wait_subtasks` (uses non-blocking `CHILD_WAIT` suspension), and `cancel_subtask`.
- **`AgentAsTool`**: Exposes any registered `RunProfile` as a synchronous tool.
- Governed durably by `SubRunPolicy(maxDepth=2, maxConcurrentChildren=4, inheritAttachments=false, allowedTools)`.
