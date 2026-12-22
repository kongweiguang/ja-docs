<!-- @author kongweiguang -->

# 原生多模态与附件预算

Ja 在底层 `ja-ai` 与核心 `ja-agent-core` 中原生支持**图片、PDF 与文本文档**多模态输入，并把**格式校验（MIME + 二进制魔数）**、**字节与数量预算**、**多租户二进制持久化**以及**压缩后的历史附件脱离**做成了统一闭环。

## 1. 支持的多模态内容块

所有附件均实现密封接口 `AttachmentContent`（`ContentBlock` 的子接口）：

| 内容块 | 对应模态（`MediaModality`） | 默认允许的 MIME 类型 |
| --- | --- | --- |
| `ImageContent(base64Data, mimeType)` | `IMAGE` | `image/png`、`image/jpeg`、`image/webp`、`image/gif` |
| `DocumentContent(base64Data, mimeType, fileName)` | `PDF` | `application/pdf` |
| `DocumentContent(base64Data, mimeType, fileName)` | `TEXT_DOCUMENT` | `text/plain`、`text/markdown`、`text/csv`、`application/json` |

### 发送多模态消息示例

```java
import io.github.kongweiguang.ja.ai.model.DocumentContent;
import io.github.kongweiguang.ja.ai.model.ImageContent;
import io.github.kongweiguang.ja.ai.model.TextContent;
import io.github.kongweiguang.ja.ai.model.UserMessage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.List;

String pngBase64 = Base64.getEncoder().encodeToString(Files.readAllBytes(Path.of("receipt.png")));
String pdfBase64 = Base64.getEncoder().encodeToString(Files.readAllBytes(Path.of("invoice.pdf")));

UserMessage multimodal = new UserMessage(List.of(
        TextContent.of("请核对这张收据截图与 PDF 发票上的总金额和税号是否一致。"),
        new ImageContent(pngBase64, "image/png"),
        new DocumentContent(pdfBase64, "application/pdf", "invoice.pdf")));

AgentRun<String> run = session.prompt(multimodal);
AgentResult<String> result = run.result().toCompletableFuture().join();
```

## 2. 附件预算与安全校验（`AttachmentLimits` & `AttachmentPolicy`）

在进入模型请求和落盘之前，`AttachmentPolicy` 会对每条消息以及整轮有效上下文中的所有附件执行严格预检：

1. **Base64 解码与真实魔数校验**：不仅信任调用方声明的 `mimeType`，还会验证实际字节头（PNG/JPEG/WebP/GIF/PDF 魔数及 UTF-8 合法性），防止伪造 MIME 攻击；
2. **四维硬预算限制**：

| 配置项（`AttachmentLimits`） | 默认值 | Spring Boot / Solon 配置键 |
| --- | --- | --- |
| `maxFileBytes`（单文件最大字节） | `10 MiB`（`10,485,760`） | `ja.agent.attachments.max-file-bytes` |
| `maxRequestBytes`（单轮总附件最大字节） | `25 MiB`（`26,214,400`） | `ja.agent.attachments.max-request-bytes` |
| `maxAttachmentsPerMessage`（单条消息最多附件数） | `8` | `ja.agent.attachments.max-attachments-per-message` |
| `maxAttachmentsPerRequest`（单轮上下文最多附件数） | `16` | `ja.agent.attachments.max-attachments-per-request` |
| `allowedMimeTypes`（允许的 MIME 集合） | 上表 9 种类型 | 代码侧通过 `AttachmentLimits` 定制 |

3. **与模型能力自动取交集**：实际生效预算为 `AttachmentLimits.intersect(runtimeLimits, modelCapabilities.attachmentLimits)`。如果当前选中的模型不支持图片或 PDF（例如保守配置的纯文本兼容网关），引擎会在发请求前立即拒绝并给出清晰错误码，不浪费上游网络流量。

### 自定义附件预算或彻底禁用附件

```java
import io.github.kongweiguang.ja.ai.model.AttachmentLimits;
import java.util.Set;

// 仅允许上传 PNG/JPEG 图片，且单文件不超过 4 MiB
AttachmentLimits imageOnly = new AttachmentLimits(
        4L * 1024 * 1024,
        12L * 1024 * 1024,
        4,
        8,
        Set.of("image/png", "image/jpeg"));

AgentRuntime runtime = Ja.agent()
        .model(ModelRef.openAi("gpt-4.1-mini"))
        .attachmentLimits(imageOnly) // 若业务完全不接受任何附件，可传 AttachmentLimits.none()
        .build();
```

## 3. 二进制持久化与按需读取

多模态附件如果直接作为大段 Base64 混在会话消息 JSON 里，会导致每次读取会话列表或历史摘要时产生巨大的 I/O 与内存开销。Ja 采用**引用与二进制分离**设计：

- 会话条目（`ja_entry`）中仅保留轻量元数据引用 **`AttachmentRef(attachmentId, modality, mimeType, fileName, sizeBytes, sha256)`**；
- 真实二进制载荷存放在按 `SessionKey(tenantId, userId, sessionId)` 隔离的存储槽（`StoredAttachment` / JDBC `ja_attachment` 表，外键 `ON DELETE CASCADE`），读写时自动校验字节长度与 64 位十六进制 SHA-256 摘要；
- **压缩自动脱离**：历史消息一旦被 `COMPACTION` 节点摘要压缩，旧附件自动退出 `effectiveHistory` 预检范围——既不会阻塞后续切换纯文本模型，也不会在估算上下文 Token 时重复加载二进制内容。
