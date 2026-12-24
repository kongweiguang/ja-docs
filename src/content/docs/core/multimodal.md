---
title: 原生多模态与附件预算
description: 原生支持图片、PDF 与文本文档输入，提供 MIME + 魔数校验、四维附件预算与多租户二进制分离持久化。
---

<!-- @author kongweiguang -->

Ja 在底层 `ja-ai` 与核心 `ja-agent-core` 中原生支持**图片、PDF 与文本文档**多模态输入，并把格式校验（MIME + 魔数）、字节/数量预算、多租户二进制分离持久化以及压缩后自动脱离做成了统一闭环。

## 1. 支持的多模态内容块

| 内容块 | 对应模态 | 默认允许 MIME |
| --- | --- | --- |
| `ImageContent(base64Data, mimeType)` | `IMAGE` | `image/png`、`image/jpeg`、`image/webp`、`image/gif` |
| `DocumentContent(base64Data, mimeType, fileName)` | `PDF` | `application/pdf` |
| `DocumentContent(base64Data, mimeType, fileName)` | `TEXT_DOCUMENT` | `text/plain`、`text/markdown`、`text/csv`、`application/json` |

```java
import io.github.kongweiguang.ja.ai.model.DocumentContent;
import io.github.kongweiguang.ja.ai.model.ImageContent;
import io.github.kongweiguang.ja.ai.model.TextContent;
import io.github.kongweiguang.ja.ai.model.UserMessage;
import java.util.List;

UserMessage multimodal = new UserMessage(List.of(
        TextContent.of("请核对这张收据截图与 PDF 发票上的总金额是否一致。"),
        new ImageContent(pngBase64, "image/png"),
        new DocumentContent(pdfBase64, "application/pdf", "invoice.pdf")));
session.prompt(multimodal);
```

## 2. 四维硬预算与安全校验

| 配置项（`AttachmentLimits`） | 默认值 | Spring / Solon 属性 |
| --- | --- | --- |
| `maxFileBytes` | `10 MiB`（`10,485,760`） | `ja.agent.attachments.max-file-bytes` |
| `maxRequestBytes` | `25 MiB`（`26,214,400`） | `ja.agent.attachments.max-request-bytes` |
| `maxAttachmentsPerMessage` | `8` | `ja.agent.attachments.max-attachments-per-message` |
| `maxAttachmentsPerRequest` | `16` | `ja.agent.attachments.max-attachments-per-request` |

实际生效上限取 `AttachmentLimits.intersect(runtimeLimits, modelCapabilities.attachmentLimits)`；若完全禁用附件可传 `AttachmentLimits.none()`。

## 3. 引用与二进制分离

会话条目（`ja_entry`）仅保存轻量元数据 `AttachmentRef`，真实二进制载荷隔离存放在 `ja_attachment`（`ON DELETE CASCADE` + 64 位 SHA-256 校验）。一旦历史消息被 `COMPACTION` 节点压缩，旧附件自动退出 `effectiveHistory` 预检范围。
