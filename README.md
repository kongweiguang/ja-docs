<!-- @author kongweiguang -->

# Ja 文档站点

Ja 0.3.0 的官方中英文文档，使用 VitePress 构建并部署到 GitHub Pages。

- 在线文档：<https://kongweiguang.github.io/ja-docs/>
- 框架仓库：<https://github.com/kongweiguang/Ja>

## 本地开发

需要 Node.js 22+ 和 pnpm 10。

```sh
pnpm install
pnpm docs:dev
```

## 构建与预览

```sh
pnpm docs:build
pnpm docs:preview
```

静态文件输出到 `docs/.vitepress/dist`。推送到 `main` 后，GitHub Actions 会构建并部署 GitHub Pages。
