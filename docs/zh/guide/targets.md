# WebMCP API 版本

可与 [eslint-plugin-webmcp](https://webmcp-plugin.ntnyq.dev/targets) 选用相同的 12 月快照。默认目标为 `latest`。包入口导出 `WebMcpTarget`、`WebMcpSnapshot`、`DEFAULT_TARGET` 和 `TARGET_ALIASES`。两个别名在本地解析，升级时可以独立更新。需要复现特定版本的行为时，请固定日期。未知目标会触发 `INVALID_OPTIONS`。

| 快照                                                                                                                                                                                           | 注册与就绪              | 发现                               | 执行                                      | 返回值                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------- | ----------------------------------------- | ---------------------------------- |
| [`draft-2026-12-29`](https://github.com/webmachinelearning/webmcp/blob/3fc5d8c627b0d97cdc3ef4bba6110aa69487b97e/index.bs) (`latest`)                                                           | `window.toolManager`    | `new ToolSource(window).tools`     | `tool.execute()`                          | JSON 值                            |
| [`draft-2026-12-24`](https://github.com/webmachinelearning/webmcp/blob/33c77fa7c2a20c1fec95dfae0eb287041d5b7980/index.bs)                                                                      | `window.toolManager`    | `new ToolSource(window).tools`     | `tool.execute()`                          | JSON 值                            |
| [`draft-2026-12-18`](https://github.com/webmachinelearning/webmcp/blob/2821e35d9e03ddd9185f8eaf8bb76c76a316d9fc/index.bs)                                                                      | `window.toolManager`    | `document.modelContext.getTools()` | `tool.execute()`                          | JSON 文本                          |
| [`draft-2026-12-10`](https://github.com/webmachinelearning/webmcp/blob/1fb314bc5a3c1acdacc9ee43791354432b897941/index.bs)                                                                      | `document.modelContext` | `document.modelContext.getTools()` | `document.modelContext.executeTool(tool)` | JSON 文本                          |
| [`chrome-2026-12-24`](https://github.com/chromium/chromium/blob/ca2a7079c95c81fded0ab5384ff8dc8e03cfcc89/third_party/blink/renderer/core/script_tools/tool_manager_tool.idl) (`chrome-latest`) | `window.toolManager`    | `new ToolSource(window).tools`     | `tool.execute()`                          | JSON 值                            |
| [`chrome-2026-12-13`](https://github.com/chromium/chromium/blob/a6707c187d1df5e54edd43d2f8216ab123b7b6e1/third_party/blink/renderer/core/script_tools/model_context.idl)                       | `document.modelContext` | `document.modelContext.getTools()` | `document.modelContext.executeTool(tool)` | 字符串原样返回，其余返回 JSON 文本 |

## 选择快照

在 `createWebMcpTestkit`、`installWebMcp` 或 Vitest、Jest、Mocha、Node.js、Bun、Rstest 的初始化选项中传入 `target`。通过 `kit.target` 读取解析后的日期快照。核心包通过 `kit.modelContext` 和 `kit.toolManager` 提供表中对应的接口，只暴露所选版本支持的入口。

六个测试框架适配器均根据 `target` 推导工具注册接口。省略该选项时，TypeScript 使用 `latest` 的单参数签名。若运行时才确定版本，可先判断 `kit.target`，再调用对应接口。

```ts
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const kit = createWebMcpTestkit({
  target: 'chrome-2026-12-13',
  validator: createAjvValidator(),
})
try {
  const context = kit.modelContext
  await context.registerTool({
    name: 'count',
    description: 'Cart size',
    execute: () => ({ count: 2 }),
  })
  const [tool] = await context.getTools()
  if (tool) console.log(await context.executeTool(tool)) // '{"count":2}'
  console.log(kit.target) // chrome-2026-12-13
} finally {
  kit.dispose()
}
```

[Playwright](../guide/browser) 使用 `test.use({ webmcpMode: 'injected', webmcpTarget: 'chrome-latest' })`。可为每个目标配置独立项目，复用同一组应用测试。原生模式直接使用 Chromium。省略 `webmcpTarget` 时自动检测，显式设置时会在操作文档时检查所需方法。缺少方法会触发 `INVALID_OPTIONS`。Chrome 快照对应固定的开发版本，与本机浏览器版本独立。

## 注册选项迁移

在 `latest` 和 `chrome-latest` 下，`toolManager.registerTool()` 从工具定义顶层读取 `signal`、`exposedToOrigins` 和 `composedUnderAncestorOrigins`。TypeScript 只接受一个参数。JavaScript 会忽略第二个参数，其中的信号无法注销工具，来源列表也不会授予访问权限。固定为 `draft-2026-12-24` 可继续使用双参数调用。

下面两个实例分别注册同一个工具。调用 `abort()` 后，两边的注册都被移除。

```ts
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const validator = createAjvValidator()
const current = createWebMcpTestkit({ target: 'latest', validator })
const previous = createWebMcpTestkit({ target: 'draft-2026-12-24', validator })
const controller = new AbortController()
const tool = { name: 'count', execute: () => 2 }
const options = {
  signal: controller.signal,
  exposedToOrigins: ['https://shop.test'],
}
try {
  await current.toolManager.registerTool({ ...tool, ...options })
  await previous.toolManager.registerTool(tool, options)
  controller.abort()
} finally {
  current.dispose()
  previous.dispose()
}
```

## 迁移应用代码

1. 将 `navigator.modelContext` 改为表中对应的入口。在同一个对象上调用 `registerTool` 和 `waitForToolsUntil(promise)`。中止注册信号即可移除工具。执行时使用发现接口返回的原始句柄。复制的句柄触发 `TypeError`，已注销或被替换的句柄触发 `NotFoundError`。
2. 通过文档注册时使用扁平定义，输入和输出 Schema 均可省略。通过管理器注册时，在顶层保留 `name` 和 `execute`。提供 [`naturalLanguageProperties`](../api/definitions) 时，必须包含 `description`、`inputSchema` 和 `outputSchema`。省略该字典时，句柄的描述为空字符串，两个 Schema 均为 `null`。
3. 12 月 18 日及之前的快照使用 `exposedTo` 和布尔注解 `readOnlyHint`、`untrustedContentHint`、`consequentialHint`、`debugging`。在文档的 `modelContext` 上监听 `toolchange`，在注册入口监听 `toolactivated` 和 `toolcancel`。后两个事件包含 `toolName`。
4. 自 12 月 24 日起，各快照使用 `exposedToOrigins` 和枚举注解 `effectHint`、`outputTrustHint`、`audienceHint`。注解字典中省略的字段默认为 `unknown`。在 `ToolSource` 上监听 `change`，每次变更后重新读取冻结的工具数组。数组初始为空，中止信号会停止观察。

```js
const controller = new AbortController()
const source = new ToolSource(window, { signal: controller.signal })
source.onchange = () => {
  console.log(source.tools.map(tool => tool.name))
}
await window.toolManager.registerTool({
  name: 'count',
  naturalLanguageProperties: {
    description: 'Cart size',
    inputSchema: {},
    outputSchema: { type: 'integer' },
    annotations: { effectHint: 'none' },
  },
  execute: () => 2,
})
controller.abort()
```

协议调用接受符合 Schema 的 JSON 对象或数组，省略输入时使用 `{}`。返回文本的快照在回调失败时抛出 `OperationError`。支持 `ToolSource` 的快照均使用 `ToolExecutionError`，在可克隆时将拒绝原因复制到 `cause`，并将未定义的 JSON 结果转换为 `null`。

## 通用测试接口与模拟范围

共享测试数据可通过 `kit.registrar` 注册，支持扁平定义。所有快照均可列出工具、等待工具、调用 `createToolSource()`、读取历史记录、导出清单和释放实例。`kit.callTool()` 保持对象输入、`{ serialized, value }` 返回值和测试包错误码。测试辅助方法返回的句柄执行后得到解析值。

模拟器统一使用 JSON 和已配置的 Schema 校验器，包括省略智能体元数据的工具。通用结构化克隆留待后续实现。浏览器发现接口仅观察安装所在的文档。显式选择提供方时使用[实例间发现](../api/discovery)或 [Playwright 子框架](../guide/browser)。模拟器校验 `composedUnderAncestorOrigins` 的语法，允许单独的 `['*']`。祖先来源组合和浏览器权限策略需要在原生环境测试。
