<!-- @author kongweiguang -->

# 原生多模态与附件预算

给 Agent 传截图、PDF 账单或 CSV 文件时，Ja 会把它们作为结构化的消息内容块（`ImageContent` / `DocumentContent`）保留下来，并交给对应的模型协议适配器转换，而不是硬拼进纯文本提示词里。

## 发送图片与文档

```java
import io.github.kongweiguang.ja.ai.domain.model.DocumentContent;
import io.github.kongweiguang.ja.ai.domain.model.ImageContent;
import io.github.kongweiguang.ja.ai.domain.model.TextContent;
import io.github.kongweiguang.ja.ai.domain.model.UserMessage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.List;

String pngBase64 = Base64.getEncoder().encodeToString(Files.readAllBytes(Path.of("error.png")));
String pdfBase64 = Base64.getEncoder().encodeToString(Files.readAllBytes(Path.of("invoice.pdf")));

UserMessage message = new UserMessage(List.of(
        TextContent.of("对比报错截图和 PDF 账单里的订单金额是否一致。"),
        new ImageContent(pngBase64, "image/png"),
        new DocumentContent(pdfBase64, "application/pdf", "invoice.pdf")));

var result = session.prompt(message).result().toCompletableFuture().join();
System.out.println(result.finalMessage().text());
```

`base64Data` 不带 `data:...;base64,` 前缀。两个 Record 的 `toString()` 都会自动脱敏，避免日志或异常意外打印附件正文。

## 支持的格式与默认预算

| 类型 | 支持的 MIME | 默认上限（`AttachmentLimits.defaults()`） |
| --- | --- | --- |
| 图片（`ImageContent`） | `image/png`, `image/jpeg`, `image/webp`, `image/gif` | 单文件 10 MiB / 单请求 25 MiB |
| 文档（`DocumentContent`） | `application/pdf`, `text/plain`, `text/markdown`, `text/csv`, `application/json` | 单消息 8 个 / 单请求 16 个 |

在请求真正发往大模型前，Ja 会先校验 MIME 白名单，再用 magic bytes 检查文件真实格式，最后做字节和数量预算检查。

## 收紧预算策略

```java
import io.github.kongweiguang.ja.ai.domain.model.AttachmentLimits;
import java.util.Set;

AttachmentLimits tenantPolicy = new AttachmentLimits(
        2L * 1024 * 1024, // 单文件最多 2 MiB
        5L * 1024 * 1024, // 单请求最多 5 MiB
        2,                // 单消息最多 2 个
        4,                // 单请求最多 4 个
        Set.of("image/png", "application/pdf"));

// 取全局策略与租户策略的更严格交集
AttachmentLimits effective = AttachmentLimits.defaults().intersect(tenantPolicy);

AgentRuntime runtime = Ja.agent()
        .model(model)
        .attachmentLimits(effective)
        .build();
```

在 Spring Boot / Solon 中直接配置 `ja.agent.attachments.*` 即可。如果使用 JDBC 存储，附件二进制会按 `SessionKey(tenantId, userId, sessionId)` 隔离落盘；同时别忘了在反向代理或上传接口层加上 HTTP body 大小限制。

[JDBC 持久化](/integrations/jdbc-store) · [会话树与隔离](/core/sessions-and-tree)
