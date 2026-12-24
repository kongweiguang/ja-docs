---
title: Models & Streaming
description: Five native streaming protocols, ModelEventSink, OkHttpTransportOptions, RetryDecision, and thoughtSignature replay.
---

<!-- @author kongweiguang -->

`ja-ai` ships zero-vendor-SDK streaming adapters for **`openai-completions`**, **`openai-responses`**, **`anthropic-messages`**, **`google-gemini`**, and **`mock`** over OkHttp `4.12.0` and Jackson `2.19.4`.

- **`OkHttpTransportOptions.defaults()`**: `10s` connect / `120s` read / `30s` write / `null` call / `128` max requests / `64` per host / `16` idle / `5m` keep-alive.
- **Custom `ModelProvider`**: Override the 3-arg **`stream(CompletionRequest, CancellationToken, ModelEventSink)`** so internal model events never drop behind bounded 256-item subscriber queues.
- **`RetryPolicy.evaluate(RetryContext) -> RetryDecision`**: Honors `Retry-After`, `maxRetryAfterWait`, injected jitter, and remaining deadline.
- **`GoogleGeminiProvider`**: Requires explicit terminal `finishReason`; premature EOF reports `C0200` (`PROTOCOL_ERROR`) rather than executing truncated tool calls.
- **`ToolCall.thoughtSignature`**: Preserved for protocol replay without leaking to user SSE frames.
- **`DefaultEventStream`**: Terminal signaling is decoupled from the 256-event history buffer so late subscribers do not falsely trigger `SlowSubscriberException`.
