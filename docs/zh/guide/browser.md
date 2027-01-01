# Playwright 与浏览器注册

使用 Playwright 的 `webmcp` 夹具调用工具并验证 DOM 状态。默认操作当前页面的主文档。注入模式可以显式选择子框架，各文档的注册表相互隔离。

## 运行浏览器测试

```sh
pnpm add -D webmcp-testkit @playwright/test@1.66.1
pnpm exec playwright install chromium
```

将下面的测试保存为 `cart.spec.ts`，把地址替换为应用地址。示例假设页面已注册 `add-to-cart`，且购物车初始为空。

```ts
import { expect, test } from 'webmcp-testkit/playwright'

test('向购物车添加两件商品', async ({ page, webmcp }) => {
  await page.goto('https://shop.test/products')
  await webmcp.waitForTool('add-to-cart', { timeoutMs: 3000 })
  const result = await webmcp.callTool('add-to-cart', {
    sku: 'apple',
    quantity: 2,
  })
  expect(result.value).toMatchObject({ success: true })
  await expect(page.getByTestId('cart-count')).toHaveText('2')
})
```

运行 `pnpm exec playwright test cart.spec.ts`。在导航前请求 `webmcp` 夹具。如果在 `beforeEach` 中打开页面，钩子的参数也要包含 `webmcp`。

## 选择执行模式

默认的 `injected` 模式会在当前页面安装内存测试实例。后续导航时，注入脚本会在应用脚本执行前安装新实例。[目标版本](./targets)默认为 `latest`，安装 `window.toolManager`、`window.ToolSource` 和 `window.ToolExecutionError`。使用 `test.use({ webmcpTarget: 'chrome-2026-12-13' })` 安装 `document.modelContext`。注入包内置 Ajv，编译 Schema 需要页面的内容安全策略允许动态生成代码。已有浏览器接口时，安装会失败。

在 `injected` 模式下设置 `webmcpTarget: 'chrome-latest'` 可测试新版 Chrome。下方的跨来源示例适用于 `latest` 和 `chrome-latest`。原生模式显式选择此快照时要求浏览器提供 `ToolSource` 和 `Tool.prototype.execute`。

使用 Chromium 原生注册与执行时，在测试文件顶层加入以下配置。

```ts
test.use({
  webmcpMode: 'native',
  launchOptions: { args: ['--enable-experimental-web-platform-features'] },
})
```

使用 HTTPS 或 localhost 等安全上下文。已验证的环境为 Playwright 1.66.1 及其配套的 Chromium 161.0.8219.4，页面通过 `window.toolManager` 注册工具。适配器监听 [CDP WebMCP 事件](https://chromedevtools.github.io/devtools-protocol/tot/WebMCP/)，通过主框架 ID 和 `toolId` 指定注册实例，按 `invocationId` 匹配响应。Chromium 负责校验与执行。缺少原生能力时返回 `INVALID_OPTIONS`，不会自动切换到注入模式。实验性启动参数仅用于独立测试浏览器。

## 夹具方法

以下四个方法均为异步方法。

| 方法                               | 结果                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| `listTools()`                      | 返回按名称排序的元数据副本。                                                              |
| `waitForTool(name, options?)`      | 每隔 25 毫秒检查一次注册状态，发现工具后返回元数据。                                      |
| `callTool(name, input?, options?)` | 默认输入为 `{}`，只发送一次 JSON 对象，返回 `{ value, serialized }`。字符串结果保留原值。 |
| `exportManifest()`                 | 返回可用于[契约比较](../api/manifests)的版本 1 快照，排除浏览器分配的标识符。             |

等待和调用均接受 `{ signal, timeoutMs }`，默认超时为 1000 毫秒，包含通信时间。取消和超时分别返回 `ABORTED` 和 `TIMED_OUT`。适配器通过页面内的控制器或 CDP 的 `cancelInvocation` 请求取消，已产生的副作用会保留。主文档替换或页面关闭会取消未完成的操作。同一文档内的历史记录和 URL 片段变化会保留调用和等待。刷新后需重新发现工具。测试结束时，夹具会报告未完成的调用（`PENDING_CALLS`）并释放资源。

## 在浏览器中直接安装

在不使用 Playwright 的浏览器测试中，先安装注册接口，再加载应用。单独导入模块不会修改全局对象。

```ts
import { installWebMcp } from 'webmcp-testkit/browser'

const kit = installWebMcp({ timeoutMs: 2000 })
try {
  await import('./app.js')
  await kit.waitForTool('add-to-cart')
  console.log(kit.listTools())
} finally {
  kit.dispose()
}
```

返回的[内存测试实例](../api/)支持现有初始化选项。目标属性已存在或从原型继承时，安装会失败。释放时只移除仍由当前实例持有的属性。每个文档使用一个实例。

在本仓库运行 `pnpm build` 后，使用 `pnpm test:playwright` 执行[两种模式的测试](https://github.com/ntnyq/webmcp-testkit/blob/main/tests/playwright/browser.spec.ts)。测试通过 Playwright 拦截 HTTPS 请求并提供页面内容。

## 声明式 HTML 表单

直接安装和注入模式会观察带有 `toolname` 与 `tooldescription` 的表单。添加、重命名、修改字段和移除表单会在 DOM 变更通知后更新工具。重名时保留已有注册。原生模式由 Chromium 处理表单。

```html
<form
  toolname="search"
  tooldescription="Find products"
  toolautosubmit
>
  <input
    name="query"
    toolparamdescription="Product name"
    required
  />
  <button>Search</button>
</form>
<script>
  document.querySelector('form').addEventListener('submit', event => {
    if (!event.agentInvoked) return
    event.preventDefault()
    event.respondWith(
      Promise.resolve({ query: event.target.elements.query.value }),
    )
  })
</script>
```

```ts
await webmcp.waitForTool('search')
const result = await webmcp.callTool('search', { query: 'apple' })
expect(result.value).toEqual({ query: 'apple' })
```

注入模式将具名控件映射为字符串、数字、布尔值或枚举，多选框和同名复选框组接受字符串数组。禁用、隐藏、密码、文件和按钮控件不参与参数生成。

同名复选框组中，每个标记为 `required` 的选项值都必须出现在数组中。缺少任一必选值时，调用返回 `INVALID_INPUT` 错误，表单保持不变。校验通过后只填写传入的字段，并派发 `input` 和 `change` 事件。

省略 `toolautosubmit` 时，先保存调用的 Promise，等待字段填好后点击提交按钮，再等待调用结果。处理函数须在提交事件期间先调用 `preventDefault()` 再调用 `respondWith()`。注入模式在自动提交时派发合成的 `submit` 事件，并拦截默认导航，未提供响应时返回 `null`。同一表单每次只接受一个调用。

## 选择子文档

注入模式下，同源框架使用 `await webmcp.forFrame(frame)`。以下示例由 `https://shop.test` 调用 `https://cart.test` 子框架中注册的工具。

```js
// https://cart.test
await window.toolManager.registerTool({
  name: 'count',
  exposedToOrigins: ['https://shop.test'],
  naturalLanguageProperties: {
    description: 'Cart size',
    inputSchema: {},
    outputSchema: { type: 'integer' },
  },
  execute: () => 2,
})
```

```ts
const frame = page.frame('cart')
if (!frame) throw new Error('Missing cart frame')
const cart = await webmcp.forFrame(frame, {
  fromOrigins: ['https://cart.test'],
})
expect((await cart.callTool('count')).value).toBe(2)
```

客户端支持上述四种文档操作。来源未被接受、选择其他页面的框架或使用原生模式时，`forFrame` 返回 `INVALID_OPTIONS`。未授权的工具在列表与清单中隐藏，按名称调用返回 `TOOL_NOT_FOUND`。声明式表单仅支持同源访问。替换框架文档或移除框架会使客户端失效（`DISPOSED`），新文档需要重新选择。详见[来源规则](../api/discovery)。
