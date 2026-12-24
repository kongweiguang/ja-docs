---
title: Multimodal & Attachments
description: Native image, PDF, and text document inputs with MIME + magic-byte checks, 4-dimensional budgets, and tenant-scoped binary storage.
---

<!-- @author kongweiguang -->

`ja-ai` and `ja-agent-core` support **image, PDF, and text document** inputs natively, unifying MIME + magic-byte validation, byte/count budgets, tenant-isolated binary persistence, and post-compaction detachment.

## 1. Supported Content Blocks

| Content Block | Modality | Default Allowed MIME Types |
| --- | --- | --- |
| `ImageContent(base64Data, mimeType)` | `IMAGE` | `image/png`, `image/jpeg`, `image/webp`, `image/gif` |
| `DocumentContent(base64Data, mimeType, fileName)` | `PDF` | `application/pdf` |
| `DocumentContent(base64Data, mimeType, fileName)` | `TEXT_DOCUMENT` | `text/plain`, `text/markdown`, `text/csv`, `application/json` |

```java
import io.github.kongweiguang.ja.ai.model.DocumentContent;
import io.github.kongweiguang.ja.ai.model.ImageContent;
import io.github.kongweiguang.ja.ai.model.TextContent;
import io.github.kongweiguang.ja.ai.model.UserMessage;
import java.util.List;

UserMessage multimodal = new UserMessage(List.of(
        TextContent.of("Check whether the receipt screenshot matches the total on the PDF invoice."),
        new ImageContent(pngBase64, "image/png"),
        new DocumentContent(pdfBase64, "application/pdf", "invoice.pdf")));
session.prompt(multimodal);
```

## 2. Four-Dimensional Hard Budgets & Validation

| Setting (`AttachmentLimits`) | Default | Spring / Solon Property |
| --- | --- | --- |
| `maxFileBytes` | `10 MiB` (`10,485,760`) | `ja.agent.attachments.max-file-bytes` |
| `maxRequestBytes` | `25 MiB` (`26,214,400`) | `ja.agent.attachments.max-request-bytes` |
| `maxAttachmentsPerMessage` | `8` | `ja.agent.attachments.max-attachments-per-message` |
| `maxAttachmentsPerRequest` | `16` | `ja.agent.attachments.max-attachments-per-request` |

Effective limits are `AttachmentLimits.intersect(runtimeLimits, modelCapabilities.attachmentLimits)`. Use `AttachmentLimits.none()` to disable attachments entirely.

## 3. Metadata / Binary Separation

Session entries (`ja_entry`) store only lightweight `AttachmentRef` metadata, while binary payloads live in `ja_attachment` (`ON DELETE CASCADE` + 64-hex SHA-256 verification). Once historical messages are compacted by a `COMPACTION` entry, old attachments automatically drop out of `effectiveHistory` preflight checks.
