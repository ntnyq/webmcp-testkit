import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'webmcp-testkit',
  lang: 'en',
  description: 'Test WebMCP tools in memory and in Chromium with Playwright.',
  cleanUrls: true,
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/logo.svg' }]],
  sitemap: { hostname: 'https://webmcp-testkit.ntnyq.dev' },
  themeConfig: {
    logo: '/logo.svg',
    i18nRouting: true,
    socialLinks: [
      { icon: 'github', link: 'https://github.com/ntnyq/webmcp-testkit' },
    ],
    search: {
      provider: 'local',
      options: {
        locales: {
          zh: {
            translations: {
              button: { buttonText: '搜索', buttonAriaLabel: '搜索文档' },
              modal: {
                noResultsText: '未找到结果',
                resetButtonTitle: '清空搜索',
                displayDetails: '显示详情',
                backButtonTitle: '返回',
                footer: {
                  selectText: '选择',
                  navigateText: '切换',
                  closeText: '关闭',
                },
              },
            },
          },
        },
      },
    },
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/guide/' },
          { text: 'API', link: '/api/' },
          { text: 'Examples', link: '/guide/examples' },
          { text: 'Contributing', link: '/contributing/' },
        ],
        sidebar: [
          {
            text: 'Guide',
            items: [
              { text: 'Getting started', link: '/guide/' },
              { text: 'Test runners', link: '/guide/runners' },
              { text: 'API targets', link: '/guide/targets' },
              { text: 'Playwright and browsers', link: '/guide/browser' },
              { text: 'Runner examples', link: '/guide/examples' },
            ],
          },
          {
            text: 'API reference',
            items: [
              { text: 'Registration and execution', link: '/api/' },
              { text: 'Tool definitions', link: '/api/definitions' },
              { text: 'Tool discovery', link: '/api/discovery' },
              { text: 'Contract snapshots', link: '/api/manifests' },
              { text: 'History, matchers and mocks', link: '/api/history' },
              { text: 'Validation and errors', link: '/api/validation' },
              { text: 'Independent core', link: '/api/core' },
            ],
          },
          {
            text: 'Contributing',
            items: [
              { text: 'Development', link: '/contributing/' },
              {
                text: 'Architecture and roadmap',
                link: '/contributing/architecture',
              },
            ],
          },
        ],
      },
    },
    zh: {
      label: '简体中文',
      lang: 'zh-CN',
      description: '在内存中或通过 Playwright 在 Chromium 中验证 WebMCP 工具。',
      themeConfig: {
        nav: [
          { text: '指南', link: '/zh/guide/' },
          { text: 'API', link: '/zh/api/' },
          { text: '示例', link: '/zh/guide/examples' },
          { text: '贡献指南', link: '/zh/contributing/' },
        ],
        sidebar: [
          {
            text: '使用指南',
            items: [
              { text: '快速开始', link: '/zh/guide/' },
              { text: '运行器配置', link: '/zh/guide/runners' },
              { text: 'API 版本', link: '/zh/guide/targets' },
              { text: 'Playwright 与浏览器', link: '/zh/guide/browser' },
              { text: '运行器示例', link: '/zh/guide/examples' },
            ],
          },
          {
            text: 'API 参考',
            items: [
              { text: '注册与调用', link: '/zh/api/' },
              { text: '工具定义与注解', link: '/zh/api/definitions' },
              { text: '工具发现', link: '/zh/api/discovery' },
              { text: '契约快照', link: '/zh/api/manifests' },
              { text: '调用记录、断言与模拟工具', link: '/zh/api/history' },
              { text: '校验与错误码', link: '/zh/api/validation' },
              { text: '独立使用核心模块', link: '/zh/api/core' },
            ],
          },
          {
            text: '贡献指南',
            items: [
              { text: '开发指南', link: '/zh/contributing/' },
              { text: '架构与路线图', link: '/zh/contributing/architecture' },
            ],
          },
        ],
        outline: { label: '本页目录' },
        docFooter: { prev: '上一页', next: '下一页' },
        sidebarMenuLabel: '菜单',
        returnToTopLabel: '返回顶部',
        langMenuLabel: '切换语言',
        darkModeSwitchLabel: '外观',
        lightModeSwitchTitle: '切换到浅色模式',
        darkModeSwitchTitle: '切换到深色模式',
      },
    },
  },
})
