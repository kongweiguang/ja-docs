---
title: Error Codes & Troubleshooting
description: Complete lookup table for all 28 stable five-character JaErrorCode entries (A0100..C0409), recommended HTTP status codes, retryability, and recovery actions.
---

<!-- @author kongweiguang -->

`io.github.kongweiguang.ja.ai.error.JaErrorCode` defines **28 stable five-character error codes** grouped into three ranges:
- **`A****` (Client / Caller)**: invalid inputs, auth, budget, attachments, or CAS conflicts;
- **`B****` (System / Runtime)**: internal state, cancellation, slow subscribers, loop detection, or unknown outcomes;
- **`C****` (Upstream / External)**: LLM provider errors, timeouts, protocol errors, structured output, or unknown admission outcomes.

## 1. Two Critical Recovery Rules (Read First)

:::danger[Never Get These Two Recovery Actions Wrong]
1. **`C0409` (`RUN_ADMISSION_OUTCOME_UNKNOWN`)**: `session.start(...)` timed out or disconnected at the admission boundary—the run may already be persisted. **Never retry with a new `operationKey`**; query the **original `operationKey`** to reconcile!
2. **`B0400` (`RUN_OUTCOME_UNKNOWN`)**: a write tool (`ReplayPolicy.NEVER`) lost confirmation after dispatch (crash, timeout, or Docker/MCP disconnect). **Never silently replay**; verify downstream truth, then call `session.resolveUnknownOutcome(...)`!
:::

## 2. `A****` — Client & Caller Errors (13 Entries)

| Code | Enum Name | Suggested HTTP | Retryable | Meaning & Recovery Action |
| --- | --- | --- | --- | --- |
| `A0100` | `INVALID_ARGUMENT` | 400 | No | Invalid parameter or missing required field; fix input and resubmit |
| `A0101` | `DIAGNOSTIC_INVALID` | 400 | No | Invalid diagnostic or structured input payload |
| `A0400` | `CLIENT_ERROR` | 400 | No | Upstream 4xx client error (not 401/413/429); check request body and model params |
| `A0401` | `UNAUTHORIZED` | 401 | No | Missing or invalid credential (401/403 bodies discarded); check `credentialId` and env/KMS |
| `A0403` | `EXECUTION_REJECTED` | 403 | No | Policy rejection, admission rejection, or runtime is `DRAINING` |
| `A0409` | `SUSPENSION_CONFLICT` | 409 | Refresh | Suspension `revision` or session tree CAS conflict (`SessionConflictException`); reload latest state and resubmit |
| `A0410` | `SUSPENSION_EXPIRED` | 410 | No | Approval/input item passed its `expiresAt` deadline |
| `A0413` | `REQUEST_TOO_LARGE` | 413 | Compact | Payload too large (HTTP 413); trigger Tier-3 compaction or shrink attachments |
| `A0415` | `UNSUPPORTED_MEDIA` | 415 | No | Disallowed attachment MIME type or unsupported model modality |
| `A0429` | `RATE_LIMITED` | 429 | **Yes** | Upstream rate limit; `RetryPolicy` backs off honoring `Retry-After` |
| `A0701` | `INVALID_ATTACHMENT` | 400 | No | Invalid Base64, failed magic-byte check, or SHA-256 mismatch |
| `A0702` | `ATTACHMENT_TOO_LARGE` | 413 | No | Exceeds per-file/per-request byte or count budget (default 10 MiB / 25 MiB) |
| `A0703` | `CONTEXT_BUDGET_EXCEEDED` | 400 | No | Context still exceeds `ContextBudget` after compaction |
| `A0704` | `BUDGET_EXCEEDED` | 429 / 402 | No | Exceeds `RunBudget` (calls/tokens/duration/cost) or missing pricing under `REQUIRE_PRICING` |

## 3. `B****` — System & Runtime Errors (6 Entries)

| Code | Enum Name | Suggested HTTP | Retryable | Meaning & Recovery Action |
| --- | --- | --- | --- | --- |
| `B0001` | `INTERNAL_ERROR` | 500 | Situational | Internal runtime error; inspect redacted logs and trace |
| `B0100` | `CANCELLED` | 499 / 200 | No | Cancelled cooperatively or by operator |
| `B0200` | `SLOW_SUBSCRIBER` | — | Reconnect | Subscriber bounded queue overflowed (`stream.gap`); fetch snapshot and reconnect SSE |
| `B0300` | `PROVIDER_NOT_FOUND` | 503 | Failover | No matching `ModelApi` / `Provider` adapter registered |
| `B0400` | `RUN_OUTCOME_UNKNOWN` | 409 | **No blind retry** | Contains `OUTCOME_UNKNOWN` tool intent; verify downstream truth and call `session.resolveUnknownOutcome(...)` |
| `B0401` | `LOOP_DETECTED` | 422 | No | `LoopGuardPolicy` stopped a repeated or failing loop |

## 4. `C****` — Upstream & External Boundary Errors (8 Entries)

| Code | Enum Name | Suggested HTTP | Retryable | Meaning & Recovery Action |
| --- | --- | --- | --- | --- |
| `C0001` | `PROVIDER_ERROR` | 502 | 5xx retryable | Upstream model returned 5xx or service failure |
| `C0100` | `NETWORK_TIMEOUT` | 504 | **Yes** | HTTP/SSE connect, read, or write timeout |
| `C0101` | `TOOL_TIMEOUT` | 504 | `SAFE` only | Tool execution timeout; `NEVER` / container / MCP writes move to `OUTCOME_UNKNOWN` |
| `C0200` | `PROTOCOL_ERROR` | 502 | Caution | Stream parsing failure or **Google Gemini premature EOF without terminal `finishReason`** |
| `C0210` | `OUTPUT_VALIDATION_FAILED` | 422 | No | Structured output failed Draft 2020-12 validation after exhausting correction attempts |
| `C0211` | `UNSUPPORTED_RESPONSE_FORMAT` | 400 | Fallback | Upstream lacks native JSON Schema; `AUTO` mode falls back to `TOOL_FALLBACK` |
| `C0212` | `CONTEXT_LENGTH_EXCEEDED` | 413 | Tier-3 compact | Upstream reported context overflow; triggers Tier-3 emergency compaction (default 1 retry) |
| `C0409` | `RUN_ADMISSION_OUTCOME_UNKNOWN` | 409 | **Check original key** | `start(...)` admission result unknown; **never rotate `operationKey`**—query the original key |
