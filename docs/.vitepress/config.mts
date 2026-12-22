// @author kongweiguang
import { defineConfig } from 'vitepress'

const mavenCentral = 'https://central.sonatype.com/artifact/io.github.kongweiguang/ja-agent-core'
const github = 'https://github.com/kongweiguang/Ja'

// Builds the shared version dropdown used by both locale navigation bars.
const versionMenu = (
  releaseText: string,
  mavenText: string,
  releaseLink = '/reference/changelog',
) => ({
  text: 'v1.0.0',
  items: [
    { text: releaseText, link: releaseLink },
    { text: mavenText, link: mavenCentral },
  ],
})

export default defineConfig({
  base: '/ja-docs/',
  title: 'Ja',
  description: 'Ja 1.0.0 — 极简纯 Java 21 后端 AI Agent 运行时框架',
  appearance: 'dark',
  lastUpdated: true,
  cleanUrls: true,
  ignoreDeadLinks: false,
  head: [
    ['link', { rel: 'icon', type: 'image/png', href: '/ja-docs/favicon.png' }],
  ],
  markdown: {
    lineNumbers: true,
    theme: {
      light: 'github-light',
      dark: 'github-dark',
    },
  },
  themeConfig: {
    logo: '/ja-icon.png',
    outline: [2, 3],
    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: { buttonText: '搜索文档...', buttonAriaLabel: '搜索文档' },
              modal: {
                noResultsText: '没有找到相关结果',
                resetButtonTitle: '清除查询条件',
                footer: { selectText: '选择', navigateText: '切换', closeText: '关闭' },
              },
            },
          },
          en: {
            translations: {
              button: { buttonText: 'Search docs...', buttonAriaLabel: 'Search documentation' },
              modal: {
                noResultsText: 'No results found',
                resetButtonTitle: 'Clear search',
                footer: { selectText: 'to select', navigateText: 'to navigate', closeText: 'to close' },
              },
            },
          },
        },
      },
    },
  },
  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      link: '/',
      title: 'Ja 文档',
      description: 'Ja 1.0.0 官方中文文档：纯 Java 21 后端 AI Agent 运行时与扩展生态。',
      themeConfig: {
        outlineTitle: '在此页面',
        returnToTopLabel: '回到顶部',
        sidebarMenuLabel: '菜单',
        darkModeSwitchLabel: '主题',
        lastUpdated: { text: '最后更新于' },
        docFooter: { prev: '上一页', next: '下一页' },
        nav: [
          { text: '入门指南', link: '/guide/quickstart' },
          { text: '核心构件', link: '/core/runtime-and-loop' },
          { text: '扩展模块', link: '/integrations/overview' },
          { text: '测试与生产', link: '/reference/production-guide' },
          { text: 'Maven Central', link: mavenCentral },
          { text: 'GitHub', link: github },
          versionMenu('变更日志', 'Maven Central'),
        ],
        sidebar: [
          {
            text: '入门指南',
            items: [
              { text: '架构总览与设计理念', link: '/guide/what-is-ja' },
              { text: '快速开始', link: '/guide/quickstart' },
              { text: 'Spring Boot 集成', link: '/guide/spring-boot' },
              { text: 'Solon 集成', link: '/guide/solon' },
              { text: 'AI 编程 Skill', link: '/guide/ai-skill' },
            ],
          },
          {
            text: '核心构件',
            items: [
              { text: '运行时、双层循环与事件', link: '/core/runtime-and-loop' },
              { text: '模型层、多协议与流式路由', link: '/core/models-and-streaming' },
              { text: '工具、中间件与安全守卫', link: '/core/tools-and-guardrails' },
              { text: '会话树、分支与三层压缩', link: '/core/sessions-and-tree' },
              { text: '持久化状态机与崩溃恢复', link: '/core/durability-and-recovery' },
              { text: 'HITL 审批与交互提问', link: '/core/hitl-approval' },
              { text: '强类型结构化输出', link: '/core/structured-output' },
              { text: '原生多模态与附件预算', link: '/core/multimodal' },
              { text: '子任务协作（Sub-run）', link: '/core/subruns' },
            ],
          },
          {
            text: '扩展模块（Extensions）',
            items: [
              { text: '扩展体系与自定义扩展', link: '/integrations/overview' },
              { text: 'JDBC 持久化（10 表）', link: '/integrations/jdbc-store' },
              { text: 'MCP 扩展', link: '/integrations/mcp' },
              { text: 'Skills 与 JDBC 技能库', link: '/integrations/skills' },
              { text: '本地工作区（Workspace）', link: '/integrations/workspace' },
              { text: 'Docker 容器沙箱', link: '/integrations/docker-sandbox' },
              { text: '可观测性与追踪', link: '/integrations/observability' },
            ],
          },
          {
            text: '测试与生产参考',
            items: [
              { text: '确定性测试与 Testkit', link: '/reference/testing-and-testkit' },
              { text: '上生产架构与检查清单', link: '/reference/production-guide' },
              { text: '模块矩阵与依赖基线', link: '/reference/modules-and-deps' },
              { text: '变更日志与 v1.0.0 升级', link: '/reference/changelog' },
            ],
          },
        ],
      },
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      title: 'Ja Docs',
      description: 'Official Ja 1.0.0 documentation: a pure Java 21 backend AI Agent runtime and extension ecosystem.',
      themeConfig: {
        outlineTitle: 'On this page',
        returnToTopLabel: 'Back to top',
        sidebarMenuLabel: 'Menu',
        darkModeSwitchLabel: 'Appearance',
        lastUpdated: { text: 'Last updated' },
        docFooter: { prev: 'Previous page', next: 'Next page' },
        nav: [
          { text: 'Guide', link: '/en/guide/quickstart' },
          { text: 'Core', link: '/en/core/runtime-and-loop' },
          { text: 'Extensions', link: '/en/integrations/overview' },
          { text: 'Reference', link: '/en/reference/production-guide' },
          { text: 'Maven Central', link: mavenCentral },
          { text: 'GitHub', link: github },
          versionMenu('Release notes', 'Maven Central', '/en/reference/changelog'),
        ],
        sidebar: [
          {
            text: 'Guide',
            items: [
              { text: 'Architecture & Philosophy', link: '/en/guide/what-is-ja' },
              { text: 'Quickstart', link: '/en/guide/quickstart' },
              { text: 'Spring Boot', link: '/en/guide/spring-boot' },
              { text: 'Solon', link: '/en/guide/solon' },
              { text: 'AI Coding Skill', link: '/en/guide/ai-skill' },
            ],
          },
          {
            text: 'Core Building Blocks',
            items: [
              { text: 'Runtime, Dual Loop & Events', link: '/en/core/runtime-and-loop' },
              { text: 'Models, Tools & Context', link: '/en/core/models-tools-context' },
              { text: 'Durability & Crash Recovery', link: '/en/core/durability-and-recovery' },
              { text: 'HITL Suspension & Ask User', link: '/en/core/hitl-approval' },
              { text: 'Structured Output & Sub-runs', link: '/en/core/structured-output' },
            ],
          },
          {
            text: 'Extensions',
            items: [
              { text: 'Extensions Overview & SPI', link: '/en/integrations/overview' },
              { text: 'JDBC AgentStore (10 Tables)', link: '/en/integrations/jdbc-store' },
              { text: 'MCP & Skills (FS / JDBC)', link: '/en/integrations/mcp-and-skills' },
              { text: 'Workspace & Docker Sandbox', link: '/en/integrations/workspace-and-sandbox' },
              { text: 'Observability & Tracing', link: '/en/integrations/observability' },
            ],
          },
          {
            text: 'Testing & Production',
            items: [
              { text: 'Testkit & StoreContract', link: '/en/reference/testing-and-testkit' },
              { text: 'Production Guide', link: '/en/reference/production-guide' },
              { text: 'Modules & Dependencies', link: '/en/reference/modules-and-deps' },
              { text: 'Changelog & v1.0 Migration', link: '/en/reference/changelog' },
            ],
          },
        ],
      },
    },
  },
})
