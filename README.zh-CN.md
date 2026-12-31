<div align="center">

<img src="./docs/public/logo.svg" width="120" alt="webmcp-testkit" />

# webmcp-testkit

[![CI](https://github.com/ntnyq/webmcp-testkit/actions/workflows/ci.yml/badge.svg)](https://github.com/ntnyq/webmcp-testkit/actions/workflows/ci.yml)
[![NPM VERSION](https://img.shields.io/npm/v/webmcp-testkit.svg)](https://www.npmjs.com/package/webmcp-testkit)
[![LICENSE](https://img.shields.io/github/license/ntnyq/webmcp-testkit.svg)](https://github.com/ntnyq/webmcp-testkit/blob/main/LICENSE)

用于 WebMCP 工具的确定性测试包。支持 **Vitest 5**、**Jest 30.5.1+（30.x）**、**Mocha 12**、**Node.js Test Runner**、**Bun 1.5+** 和 **Rstest 1**：每个测试拥有独立的工具注册表和调用记录，可以验证输入和输出契约、业务副作用、取消、超时和卸载行为。

[中文文档](https://webmcp-testkit.ntnyq.dev/zh/) · [English](./README.md)

</div>

## 安装

```sh
pnpm add -D webmcp-testkit vitest
```

运行环境为 Node.js `^22.18.0 || ^24.11.0 || >=26.0.0`，使用 ESM。其他运行器的依赖见[安装指南](https://webmcp-testkit.ntnyq.dev/zh/guide/)。

## 快速开始

```ts
import { test } from 'webmcp-testkit/vitest'

test('注册、校验和调用工具', async ({ webmcp, expect }) => {
  await webmcp.registrar.registerTool({
    name: 'greet',
    description: '按姓名返回问候语',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', minLength: 1 } },
      required: ['name'],
      additionalProperties: false,
    },
    execute(input) {
      return { message: `你好，${input['name']}` }
    },
  })

  const result = await webmcp.callTool('greet', { name: 'Ada' })
  expect(result.value).toEqual({ message: '你好，Ada' })
  await expect(webmcp.callTool('greet', { name: 42 })).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  })
})
```

实际应用中，把 `webmcp.registrar` 注入业务注册函数，让测试调用真实业务逻辑。参见[购物车注册示例](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/cart.ts)和[购物车测试](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/cart.test.ts)，包括输入校验、状态变化、组件卸载和同名工具并发隔离。

## API 版本

核心包、测试框架初始化选项和 `installWebMcp()` 均可通过 `target` 选择与 [eslint-plugin-webmcp](https://webmcp-plugin.ntnyq.dev/targets) 一致的快照。默认 `latest` 对应 `draft-2026-12-29`，使用 `window.toolManager` 和 `ToolSource`。`chrome-latest` 对应 `chrome-2026-12-24`，使用相同的接口。两个版本均将注册选项放在工具定义顶层。需要通过第二个参数传入选项时，可固定为 `draft-2026-12-24`。需要 `document.modelContext` 时可固定为 `chrome-2026-12-13`。较早的草案可固定为 `draft-2026-12-18` 或 `draft-2026-12-10`。通过 `kit.target` 查看实际快照。Playwright 使用 `webmcpTarget`。详见[版本矩阵与迁移指南](https://webmcp-testkit.ntnyq.dev/zh/guide/targets)。

## 浏览器测试

安装 `@playwright/test@1.66.1` 并运行 `pnpm exec playwright install chromium`。从 `webmcp-testkit/playwright` 导入 `test` 和 `expect`。`webmcp` 夹具默认在导航前注入注册表。执行原生工具时，设置 `webmcpMode: 'native'` 并按[浏览器指南](https://webmcp-testkit.ntnyq.dev/zh/guide/browser)配置 Chromium 启动参数。直接安装时，调用 `webmcp-testkit/browser` 的 `installWebMcp()`，测试结束后释放返回的实例。

注入模式自动发现带有 `toolname` 和 `tooldescription` 的表单。使用 `await webmcp.forFrame(frame)` 选择同源子文档。跨来源调用要求提供方通过 `exposedToOrigins` 授权，调用方通过 `fromOrigins` 接受来源。内存测试可使用 [`createToolSource({ target, fromOrigins })`](https://webmcp-testkit.ntnyq.dev/zh/api/discovery) 验证相同的访问规则。

## 文档

- [使用指南](https://webmcp-testkit.ntnyq.dev/zh/guide/)
- [运行器配置](https://webmcp-testkit.ntnyq.dev/zh/guide/runners)
- [购物车示例](https://webmcp-testkit.ntnyq.dev/zh/guide/examples)
- [API 参考](https://webmcp-testkit.ntnyq.dev/zh/api/)
- [开发指南](https://webmcp-testkit.ntnyq.dev/zh/contributing/)
- [架构与路线图](https://webmcp-testkit.ntnyq.dev/zh/contributing/architecture)

## 许可证

[MIT](./LICENSE) © 2026-PRESENT [ntnyq](https://github.com/ntnyq)
