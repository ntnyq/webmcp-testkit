# 动态注册与工具发现

使用 `listTools()` 立即读取当前实例的元数据快照。使用 `createToolSource()` 持续观察当前实例或指定的提供方。

```ts
import { createMockTool } from 'webmcp-testkit'
import { test } from 'webmcp-testkit/vitest'

test('product lookup lifecycle', async ({ webmcp, expect }) => {
  const lifetime = new AbortController()
  const source = webmcp.createToolSource()
  const changes: string[][] = []
  source.addEventListener('change', () => {
    changes.push(source.tools.map(tool => tool.name))
  })

  const found = webmcp.waitForTool('lookup')
  const setup = Promise.resolve().then(() =>
    webmcp.toolManager.registerTool(
      createMockTool({
        name: 'lookup',
        description: 'Look up a product',
        result: { price: 12 },
      }),
      { signal: lifetime.signal },
    ),
  )
  webmcp.toolManager.waitForToolsUntil(setup)
  await webmcp.waitForToolsReady()
  await setup
  const tool = await found
  expect(await tool.execute({ id: 7 })).toEqual({ price: 12 })

  const removed = webmcp.waitForToolRemoval('lookup')
  lifetime.abort()
  await removed
  expect(changes).toEqual([['lookup'], []])
  await expect(tool.execute()).rejects.toMatchObject({ code: 'TOOL_NOT_FOUND' })
})
```

### 观察工具变化

- 即使已有工具，`source.tools` 初始也为空。微任务会发布按名称排序的冻结数组。同一轮同步变更合并处理，注册集合发生变化时通过 `addEventListener` 和 `onchange` 通知监听器。注册失败时快照保持不变。
- 每个 `Tool` 都有独立的扁平元数据。`execute(input?, options?)` 沿用 `callTool` 的校验、超时、取消和调用记录逻辑，直接返回解析后的值。注销后旧引用失效，即使重新注册同名工具也不会调用新工具。已开始的调用可以继续完成。
- 中止传给 `createToolSource({ signal })` 的信号会立即清空该来源。清空前有工具时，会异步发送最后一次变更事件。注册和其他观察者保持有效。传入已中止的信号会得到始终为空的来源。销毁实例时会静默清空来源，尚未完成的等待以 `DISPOSED` 失败。

### 等待工具和初始化

`waitForTool(name)` 在指定名称存在时返回工具引用，`waitForToolRemoval(name)` 在名称不存在时完成。两者都会立即检查注册表，并在每次变更时重新检查，因此可以观察到同一轮同步变更中的中间状态。

`toolManager.waitForToolsUntil(promise)` 和别名 `webmcp.waitForToolsUntil(promise)` 立即返回。每次调用都会推迟就绪时间，直到对应的 Promise 成功、失败或达到实例的 `timeoutMs`（默认 1,000 毫秒）。期间仍可发现和执行工具。`waitForToolsReady()` 会等到所有初始化任务结束或到达期限，包括等待期间新增的任务。要检查初始化错误，请单独等待原始 Promise。

三个等待方法均支持在末尾传入 `{ signal, timeoutMs }`，默认使用实例的超时时间。取消和超时分别以 `ABORTED` 和 `TIMED_OUT` 结束本次等待，初始化任务可以继续执行。等待操作不增加调用记录，也不影响 `assertIdle()`。

## 跨文档调用

为调用方与提供方分别设置 `origin`。同源时只需指定 `target`。跨来源时，[WebMCP 的双向授权规则](https://webmachinelearning.github.io/webmcp/#toolsource)要求调用方接受提供方的来源，提供方逐个工具授权调用方。

```ts
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const validator = createAjvValidator()
const caller = createWebMcpTestkit({ validator, origin: 'https://shop.test' })
const target = createWebMcpTestkit({ validator, origin: 'https://cart.test' })
try {
  const source = caller.createToolSource({
    target,
    fromOrigins: ['https://cart.test'],
  })
  await target.registrar.registerTool(
    { name: 'count', description: 'Cart size', execute: () => 2 },
    { exposedToOrigins: ['https://shop.test'] },
  )
  console.log(await source.tools[0]?.execute()) // 2
} finally {
  caller.dispose()
  target.dispose()
}
```

来源按协议、主机名和端口匹配，支持 HTTPS 以及本机开发使用的 HTTP localhost、127.0.0.0/8 和 [::1]。通配符、凭据、路径、查询参数、片段和不透明来源会触发 `INVALID_OPTIONS`。授权列表在创建时复制。未授权的工具在观察结果中不可见。提供方负责校验、执行和记录调用。任一方释放实例都会清空观察结果，旧句柄无法调用同名的新注册。
