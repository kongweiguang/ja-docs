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
  text: 'v0.3.0',
  items: [
    { text: releaseText, link: releaseLink },
    { text: mavenText, link: mavenCentral },
  ],
})

export default defineConfig({
  base: '/ja-docs/',
  title: 'Ja',
  description: 'Ja 0.3.0 — 极简纯 Java 21 后端 AI Agent 运行时框架',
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
      description: 'Ja 0.3.0 官方中文文档：纯 Java 21 后端 AI Agent 运行时。',
      themeConfig: {
        outlineTitle: '在此页面',
        returnToTopLabel: '回到顶部',
        sidebarMenuLabel: '菜单',
        darkModeSwitchLabel: '主题',
        lastUpdated: { text: '最后更新于' },
        docFooter: { prev: '上一页', next: '下一页' },
        nav: [
          { text: '指南', link: '/guide/quickstart' },
          { text: '核心组件', link: '/core/runtime-and-loop' },
          { text: '生态集成', link: '/integrations/jdbc-store' },
          { text: '生产参考', link: '/reference/production-guide' },
          { text: 'Maven Central', link: mavenCentral },
          { text: 'GitHub', link: github },
          versionMenu('变更日志', 'Maven Central'),
        ],
        sidebar: [
          {
            text: '指南',
            items: [
              { text: 'Ja 是什么', link: '/guide/what-is-ja' },
              { text: '快速开始', link: '/guide/quickstart' },
              { text: 'Spring Boot 集成', link: '/guide/spring-boot' },
              { text: 'Solon 集成', link: '/guide/solon' },
              { text: 'AI 编程 Skill', link: '/guide/ai-skill' },
            ],
          },
          {
            text: '核心组件',
            items: [
              { text: '运行时与双层循环', link: '/core/runtime-and-loop' },
              { text: '模型与流式协议', link: '/core/models-and-streaming' },
              { text: '工具与安全守卫', link: '/core/tools-and-guardrails' },
              { text: '会话树、分支与压缩', link: '/core/sessions-and-tree' },
              { text: 'HITL 审批', link: '/core/hitl-approval' },
              { text: '结构化输出', link: '/core/structured-output' },
              { text: '多模态与附件预算', link: '/core/multimodal' },
              { text: '子任务协作', link: '/core/subruns' },
            ],
          },
          {
            text: '生态集成',
            items: [
              { text: 'JDBC 持久化', link: '/integrations/jdbc-store' },
              { text: 'MCP', link: '/integrations/mcp' },
              { text: 'Skills', link: '/integrations/skills' },
              { text: '可观测性', link: '/integrations/observability' },
            ],
          },
          {
            text: '生产与参考',
            items: [
              { text: '上生产指南', link: '/reference/production-guide' },
              { text: '模块与依赖', link: '/reference/modules-and-deps' },
              { text: '变更日志', link: '/reference/changelog' },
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
      description: 'Official Ja 0.3.0 documentation: a pure Java 21 backend AI Agent runtime.',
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
          { text: 'Integrations', link: '/en/integrations/jdbc-store' },
          { text: 'Reference', link: '/en/reference/production-guide' },
          { text: 'Maven Central', link: mavenCentral },
          { text: 'GitHub', link: github },
          versionMenu('Release notes', 'Maven Central', '/en/reference/changelog'),
        ],
        sidebar: [
          {
            text: 'Guide',
            items: [
              { text: 'What is Ja?', link: '/en/guide/what-is-ja' },
              { text: 'Quickstart', link: '/en/guide/quickstart' },
              { text: 'Spring Boot', link: '/en/guide/spring-boot' },
              { text: 'Solon', link: '/en/guide/solon' },
              { text: 'AI Coding Skill', link: '/en/guide/ai-skill' },
            ],
          },
          {
            text: 'Core',
            items: [
              { text: 'Runtime and dual loop', link: '/en/core/runtime-and-loop' },
              { text: 'HITL approval', link: '/en/core/hitl-approval' },
              { text: 'Structured output', link: '/en/core/structured-output' },
            ],
          },
          {
            text: 'Integrations',
            items: [
              { text: 'JDBC store', link: '/en/integrations/jdbc-store' },
              { text: 'MCP and Skills', link: '/en/integrations/mcp-and-skills' },
            ],
          },
          {
            text: 'Production reference',
            items: [
              { text: 'Production guide', link: '/en/reference/production-guide' },
              { text: 'Modules and dependencies', link: '/en/reference/modules-and-deps' },
              { text: 'Release notes', link: '/en/reference/changelog' },
            ],
          },
        ],
      },
    },
  },
})
