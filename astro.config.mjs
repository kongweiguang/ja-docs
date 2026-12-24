// @author kongweiguang
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import starlightThemeBlack from 'starlight-theme-black';
import starlightLlmsTxt from 'starlight-llms-txt';

const BASE_PATH = '/ja-docs';
const INTERNAL_PREFIXES = [
	'/guide/',
	'/core/',
	'/integrations/',
	'/reference/',
	'/en/',
	'/llms.txt',
	'/llms-full.txt',
	'/llms-small.txt',
];

/**
 * Rewrites root-relative internal documentation URLs to include the GitHub Pages base path.
 * Keeps markdown prose clean and portable across hosting roots.
 */
function rewriteInternalHref(url) {
	if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) {
		return url;
	}
	if (url === BASE_PATH || url.startsWith(`${BASE_PATH}/`)) {
		return url;
	}
	if (url === '/') {
		return `${BASE_PATH}/`;
	}
	if (url === '/en') {
		return `${BASE_PATH}/en/`;
	}
	if (INTERNAL_PREFIXES.some((prefix) => url.startsWith(prefix))) {
		return `${BASE_PATH}${url}`;
	}
	return url;
}

/**
 * Registers a Sätteri mdast plugin (Astro 7 default markdown engine) that prefixes
 * root-relative internal links with `/ja-docs` during both `dev` and `build`.
 */
function prefixBaseLinksIntegration() {
	const satteriPlugin = {
		name: 'ja-prefix-base-links',
		link(node) {
			if (!node || typeof node.url !== 'string') return;
			const nextUrl = rewriteInternalHref(node.url);
			if (nextUrl !== node.url) {
				return { ...node, url: nextUrl };
			}
		},
	};

	return {
		name: 'ja-prefix-base-links-integration',
		hooks: {
			'astro:config:setup': ({ config }) => {
				const existingProcessor = config.markdown?.processor;
				if (existingProcessor?.name === 'satteri' && Array.isArray(existingProcessor.options?.mdastPlugins)) {
					existingProcessor.options.mdastPlugins.push(satteriPlugin);
				}
			},
		},
	};
}

export default defineConfig({
	site: 'https://kongweiguang.github.io',
	base: BASE_PATH,
	integrations: [
		// astro-mermaid MUST be registered before Starlight so Sätteri transforms ```mermaid blocks first.
		mermaid({
			theme: 'neutral',
			autoTheme: true,
			enableLog: false,
		}),
		prefixBaseLinksIntegration(),
		starlight({
			title: {
				'zh-CN': 'Ja 文档',
				en: 'Ja Docs',
			},
			description: 'Ja 1.0.0 — 极简纯 Java 21 后端 AI Agent 运行时框架官方文档',
			logo: {
				src: './src/assets/ja-icon.png',
				alt: 'Ja',
			},
			favicon: '/favicon.png',
			defaultLocale: 'root',
			locales: {
				root: { label: '简体中文', lang: 'zh-CN' },
				en: { label: 'English', lang: 'en' },
			},
			social: [
				{ icon: 'github', label: 'GitHub', href: 'https://github.com/kongweiguang/Ja' },
			],
			editLink: {
				baseUrl: 'https://github.com/kongweiguang/ja-docs/edit/main/',
			},
			lastUpdated: true,
			customCss: ['./src/styles/custom.css'],
			plugins: [
				starlightThemeBlack({
					navLinks: [
						{
							slug: 'guide/quickstart',
							translations: { 'zh-CN': '入门', en: 'Guide' },
						},
						{
							slug: 'core/runtime-and-loop',
							translations: { 'zh-CN': '核心', en: 'Core' },
						},
						{
							slug: 'integrations/overview',
							translations: { 'zh-CN': '扩展', en: 'Extensions' },
						},
						{
							slug: 'guide/cookbook',
							translations: { 'zh-CN': '实战', en: 'Cookbook' },
						},
						{
							slug: 'guide/ai-skill',
							translations: { 'zh-CN': 'AI Skill', en: 'AI Skill' },
						},
						{
							slug: 'reference/error-codes',
							translations: { 'zh-CN': '参考', en: 'Reference' },
						},
					],
					docs: {
						showMarkdownActions: true,
					},
				}),
				starlightLlmsTxt({
					projectName: 'Ja 1.0',
					description:
						'Minimal, pure Java 21 backend AI Agent runtime framework (io.github.kongweiguang:ja-*, v1.0.0) with Pi dual-loop execution, durable tool ledgers, unified HITL suspension, multi-tenant JDBC, MCP, Skills, Workspace/Docker sandbox, and Spring Boot/Solon starters.',
					details: [
						'Key rules for AI coding agents generating Ja 1.0.0 code:',
						'- Compile with Java 21 (--release 21) and -parameters.',
						'- Build one shared AgentRuntime per application; open sessions per request via SessionKey(tenantId, userId, sessionId).',
						'- Use .store(store) (NOT .sessionStore(store)), AgentRun<T> (NOT StructuredAgentRun<T>), and session.openSuspension / submitSuspension (NOT approval/resume).',
						'- Split POST /runs (idempotent by operationKey; never switch key on C0409) from GET /runs/{runId}/events (dual-cursor Last-Event-ID, deliveryMode: REPLAY | LIVE).',
						'- Install the modular skill via: npx skills add kongweiguang/Ja',
					].join('\n'),
					customSets: [
						{
							label: 'Guides & Starters',
							description: 'Quickstart, Architecture, Spring Boot, Solon, Cookbook, AI Coding Skill',
							paths: ['guide/**', 'en/guide/**'],
						},
						{
							label: 'Core Runtime',
							description:
								'RunEngine, Models, Tools, Tree Sessions, Durability, HITL, Structured Output, Multimodal, Sub-runs',
							paths: ['core/**', 'en/core/**'],
						},
						{
							label: 'Extensions',
							description: 'JDBC Store, MCP, Skills, JDBC Skills, Workspace, Docker Sandbox, Observability',
							paths: ['integrations/**', 'en/integrations/**'],
						},
						{
							label: 'Reference',
							description: 'Error Codes, Testkit, Production Guide, Modules, Changelog',
							paths: ['reference/**', 'en/reference/**'],
						},
					],
					optionalLinks: [
						{
							label: 'GitHub Repository',
							url: 'https://github.com/kongweiguang/Ja',
							description: 'Ja 1.0.0 source code, SKILL.md, and modular skills/ja-agent/',
						},
						{
							label: 'Maven Central',
							url: 'https://central.sonatype.com/artifact/io.github.kongweiguang/ja-agent-core',
							description: 'Published io.github.kongweiguang:ja-* artifacts',
						},
					],
				}),
			],
			sidebar: [
				{
					label: '入门指南',
					translations: { en: 'Guide' },
					items: [
						{ slug: 'guide/what-is-ja', label: '架构总览与设计理念', translations: { en: 'Architecture & Philosophy' } },
						{ slug: 'guide/quickstart', label: '快速开始', translations: { en: 'Quickstart' } },
						{ slug: 'guide/spring-boot', label: 'Spring Boot 集成', translations: { en: 'Spring Boot' } },
						{ slug: 'guide/solon', label: 'Solon 集成', translations: { en: 'Solon' } },
						{
							slug: 'guide/cookbook',
							label: '端到端实战 Cookbook',
							translations: { en: 'End-to-End Cookbook' },
							badge: { text: 'New', variant: 'tip' },
						},
						{ slug: 'guide/ai-skill', label: 'AI 编程 Skill 与 llms.txt', translations: { en: 'AI Coding Skill & llms.txt' } },
					],
				},
				{
					label: '核心构件',
					translations: { en: 'Core Building Blocks' },
					items: [
						{ slug: 'core/runtime-and-loop', label: '运行时、双层循环与事件', translations: { en: 'Runtime, Dual Loop & Events' } },
						{ slug: 'core/models-and-streaming', label: '模型层、多协议与流式路由', translations: { en: 'Models & Streaming' } },
						{ slug: 'core/tools-and-guardrails', label: '工具、中间件与安全守卫', translations: { en: 'Tools & Guardrails' } },
						{ slug: 'core/sessions-and-tree', label: '会话树、分支与三层压缩', translations: { en: 'Tree Sessions & Compaction' } },
						{ slug: 'core/durability-and-recovery', label: '持久化状态机与崩溃恢复', translations: { en: 'Durability & Recovery' } },
						{ slug: 'core/hitl-approval', label: 'HITL 审批与交互提问', translations: { en: 'HITL Suspension & Ask User' } },
						{ slug: 'core/structured-output', label: '强类型结构化输出', translations: { en: 'Structured Output' } },
						{ slug: 'core/multimodal', label: '原生多模态与附件预算', translations: { en: 'Multimodal & Attachments' } },
						{ slug: 'core/subruns', label: '子任务协作（Sub-run）', translations: { en: 'Sub-runs & Delegation' } },
					],
				},
				{
					label: '扩展模块',
					translations: { en: 'Extensions' },
					items: [
						{ slug: 'integrations/overview', label: '扩展体系与自定义扩展', translations: { en: 'Extensions Overview & SPI' } },
						{ slug: 'integrations/jdbc-store', label: 'JDBC 持久化（10 表）', translations: { en: 'JDBC AgentStore' } },
						{ slug: 'integrations/mcp', label: 'MCP 扩展', translations: { en: 'MCP Extension' } },
						{ slug: 'integrations/skills', label: 'Skills 与 JDBC 技能库', translations: { en: 'Skills & JDBC Skills' } },
						{ slug: 'integrations/workspace', label: '本地工作区（Workspace）', translations: { en: 'Workspace Extension' } },
						{ slug: 'integrations/docker-sandbox', label: 'Docker 容器沙箱', translations: { en: 'Docker Sandbox' } },
						{ slug: 'integrations/observability', label: '可观测性与追踪', translations: { en: 'Observability & Tracing' } },
					],
				},
				{
					label: '测试与生产参考',
					translations: { en: 'Reference' },
					items: [
						{
							slug: 'reference/error-codes',
							label: '错误码与排障手册',
							translations: { en: 'Error Codes & Troubleshooting' },
							badge: { text: 'New', variant: 'note' },
						},
						{ slug: 'reference/testing-and-testkit', label: '确定性测试与 Testkit', translations: { en: 'Testkit & StoreContract' } },
						{ slug: 'reference/production-guide', label: '上生产架构与检查清单', translations: { en: 'Production Guide' } },
						{ slug: 'reference/modules-and-deps', label: '模块矩阵与依赖基线', translations: { en: 'Modules & Dependencies' } },
						{ slug: 'reference/changelog', label: '变更日志与 v1.0.0 升级', translations: { en: 'Changelog & Migration' } },
					],
				},
			],
		}),
	],
});
