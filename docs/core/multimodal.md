<!-- @author kongweiguang -->

# 原生多模态与附件预算

Ja 将附件保留为消息内容块，而不是先把二进制内容拼进提示文本。0.3.0 的公共模型支持图片内容与文档内容；provider adapter 根据声明能力映射到目标协议。

## 预算与验证

`AttachmentLimits` 由以下维度约束：

- 单文件解码后字节数 `maxFileBytes`。
- 一个 request 的附件总字节数 `maxRequestBytes`。
- 每条 message 和整个 request 的附件数量。
- 允许的 MIME 类型集合。

应用层先检查声明 MIME，再以 magic bytes 核对文件实际格式，且在 provider request 创建前完成大小预算。该路径支持图片、PDF 和文本文档；不在 allowlist 的类型应在入口拒绝。

starter 属性映射到 `ja.agent.attachments.*`。`AttachmentLimits.defaults()` 的精确数值来自 `ja-ai` 常量；生产环境可按模型限制、上传入口和租户配额进一步收紧。`intersect` 取较严格的字节、数量与 MIME 交集，适用于把全局策略和租户策略合并。

## 存储与隔离

持久化附件与会话条目绑定，并使用 `SessionKey` 的 tenant/user/session 分区键。不要把短期下载 URL 当作永久附件标识，也不要让跨租户的 blob 查找只依赖 attachment id。

::: warning 先做入口限制
上传服务还应限制 HTTP body 总长、请求速率和临时文件用量。Ja 的 attachment budget 在消息进入模型协议映射前生效，无法替代反向代理和上传 API 的网络层限制。
:::

[会话树与持久化](/core/sessions-and-tree) · [JDBC 二进制列](/integrations/jdbc-store)
