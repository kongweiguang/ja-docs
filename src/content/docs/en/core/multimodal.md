---
title: Multimodal & Attachments
description: Native image, PDF, and text document inputs with magic-byte validation, AttachmentLimits budgets, and separated binary storage.
---

<!-- @author kongweiguang -->

Ja supports `ImageContent` (`image/png`, `image/jpeg`, `image/webp`, `image/gif`) and `DocumentContent` (`application/pdf`, `text/plain`, `text/markdown`, `text/csv`, `application/json`).

- **Default `AttachmentLimits`**: `10 MiB` per file, `25 MiB` per request, `8` per message, `16` per request — intersected with `modelCapabilities.attachmentLimits`.
- **Storage separation**: Entries store lightweight `AttachmentRef` metadata; binary blobs live in tenant-scoped `ja_attachment` rows with SHA-256 verification and cascade deletes.
- **Compaction-aware**: Compacted-away attachments leave `effectiveHistory` and no longer block later turns or model switches.
