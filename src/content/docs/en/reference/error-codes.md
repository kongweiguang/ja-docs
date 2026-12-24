---
title: Error Codes & Troubleshooting
description: All 28 JaErrorCode values (A0100..C0409) with recommended HTTP statuses, retryability, and recovery guidance.
---

<!-- @author kongweiguang -->

:::danger[Two Critical Recovery Rules]
1. **`C0409` (`RUN_ADMISSION_OUTCOME_UNKNOWN`)**: Never switch `operationKey` — reconcile by looking up the original key.
2. **`B0400` (`RUN_OUTCOME_UNKNOWN`)**: Never silently replay — verify downstream state and call `session.resolveUnknownOutcome(...)`.
:::

| Code | Enum | HTTP | Retryable | Recovery Action |
| --- | --- | --- | --- | --- |
| `A0100` | `INVALID_ARGUMENT` | 400 | No | Fix invalid or missing request fields |
| `A0101` | `DIAGNOSTIC_INVALID` | 400 | No | Fix invalid diagnostic or structured payload |
| `A0400` | `CLIENT_ERROR` | 400 | No | Inspect upstream 4xx response details |
| `A0401` | `UNAUTHORIZED` | 401 | No | Check `credentialId` and env/KMS secret |
| `A0403` | `EXECUTION_REJECTED` | 403 | No | Policy/admission denial or runtime `DRAINING` |
| `A0409` | `SUSPENSION_CONFLICT` | 409 | Refresh | Re-read revision / session state and retry |
| `A0410` | `SUSPENSION_EXPIRED` | 410 | No | Approval/input item passed `expiresAt` |
| `A0413` | `REQUEST_TOO_LARGE` | 413 | Compact | Triggers Tier-3 overflow compaction or reduce payload |
| `A0415` | `UNSUPPORTED_MEDIA` | 415 | No | Unsupported MIME type or model capability |
| `A0429` | `RATE_LIMITED` | 429 | Yes | Exponential backoff honoring `Retry-After` |
| `A0701` | `INVALID_ATTACHMENT` | 400 | No | Invalid Base64, magic bytes, or SHA-256 mismatch |
| `A0702` | `ATTACHMENT_TOO_LARGE` | 413 | No | Exceeds `AttachmentLimits` byte/count caps |
| `A0703` | `CONTEXT_BUDGET_EXCEEDED` | 400 | No | Still exceeds context budget after compaction |
| `A0704` | `BUDGET_EXCEEDED` | 429/402 | No | Exceeds `RunBudget` or missing pricing under `REQUIRE_PRICING` |
| `B0001` | `INTERNAL_ERROR` | 500 | Maybe | Inspect redacted logs and trace context |
| `B0100` | `CANCELLED` | 499/200 | No | Cancelled by token or business abort |
| `B0200` | `SLOW_SUBSCRIBER` | — | Reconnect | Fetch snapshot and reconnect SSE on `stream.gap` |
| `B0300` | `PROVIDER_NOT_FOUND` | 503 | Failover | Missing provider adapter for `ModelApi` |
| `B0400` | `RUN_OUTCOME_UNKNOWN` | 409 | Never blind | Verify downstream and call `resolveUnknownOutcome` |
| `B0401` | `LOOP_DETECTED` | 422 | No | Terminated by `LoopGuardPolicy` |
| `C0001` | `PROVIDER_ERROR` | 502 | 5xx | Upstream model service failure |
| `C0100` | `NETWORK_TIMEOUT` | 504 | Yes | HTTP/SSE timeout |
| `C0101` | `TOOL_TIMEOUT` | 504 | `SAFE` only | `NEVER`/remote/container tools go `OUTCOME_UNKNOWN` |
| `C0200` | `PROTOCOL_ERROR` | 502 | Caution | Malformed stream or Gemini EOF without `finishReason` |
| `C0210` | `OUTPUT_VALIDATION_FAILED` | 422 | No | Exhausted structured output self-correction attempts |
| `C0211` | `UNSUPPORTED_RESPONSE_FORMAT` | 400 | Fallback | `AUTO` downgrades to `TOOL_FALLBACK` |
| `C0212` | `CONTEXT_LENGTH_EXCEEDED` | 413 | Compact | Triggers Tier-3 overflow compaction retry |
| `C0409` | `RUN_ADMISSION_OUTCOME_UNKNOWN` | 409 | Same key | Reconcile by querying the original `operationKey` |
