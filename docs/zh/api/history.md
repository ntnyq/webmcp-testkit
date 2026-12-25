# 调用记录、断言和 Mock 工具

`createWebMcpTestkit` 和六个运行器的配置都接受 `history`。默认保留所有调用，`getCalls()` 只返回原有字段。输入或结果可能包含敏感信息时，请按需开启记录。

```ts
import { expect } from 'vitest'
import { createMockTool } from 'webmcp-testkit'
import { createWebMcpTest, webMcpMatchers } from 'webmcp-testkit/vitest'

expect.extend(webMcpMatchers)
const test = createWebMcpTest({
  history: {
    captureInput: true,
    captureOutput: true,
    captureTiming: true,
    maxEntries: 100,
  },
})

test('lookup', async ({ webmcp }) => {
  const lookup = createMockTool({
    name: 'lookup',
    description: 'Look up a product',
    annotations: { effectHint: 'none' },
    result: { price: 12 },
    delayMs: 5,
  })
  await webmcp.registrar.registerTool(lookup)
  expect(webmcp).toHaveTool('lookup')
  expect(webmcp).toHaveToolCount(1)
  expect(webmcp).toHaveToolMatching('lookup', {
    annotations: { effectHint: 'none' },
  })

  await webmcp.callTool('lookup', { id: 7 })
  expect(webmcp).toHaveCalledTool('lookup')
  expect(webmcp).toHaveCalledToolTimes('lookup', 1)
  expect(webmcp).toHaveCalledToolWith('lookup', { id: 7 })
  expect(webmcp).toHaveSucceededToolCall('lookup')
  expect(webmcp).not.toHaveFailedToolCall('lookup', 'INVALID_OUTPUT')
  expect(webmcp).toBeIdle()
  expect(webmcp.getCalls()[0]?.output).toEqual({ price: 12 })
})
```

- `captureInput` 保存校验和执行前的 JSON 输入。输入序列化完成前就失败的调用没有 `input` 字段。
- `captureOutput` 保存成功调用的 JSON 解析结果 `output`。每次读取都会返回独立副本。
- `captureTiming` 记录开始时间 `startedAt`（Unix 毫秒时间戳），调用结束后增加耗时 `durationMs`。三个开关默认均为 `false`。
- `maxEntries` 接受正安全整数。历史断言只统计最近发起的 N 次调用，包括挂起和失败的调用。调用 ID 持续递增。旧记录移除后，取消操作、`assertIdle()` 和 `toBeIdle()` 仍覆盖全部挂起调用。

Vitest、Jest、Bun 和 Rstest 共用这些 matcher。工具发现断言接受实例或 `listTools()` 的结果，元数据支持嵌套对象的部分匹配，数组按顺序逐项比较。调用断言接受实例。`toHaveCalledToolWith` 比较完整的 JSON 输入，忽略对象键的顺序。指定工具有调用记录却没有可用输入时，即使使用 `.not` 也会抛出错误。`toHaveFailedToolCall(name)` 省略错误码时匹配任意失败。Node.js 和 Mocha 可以使用原生断言检查相同的调用记录。

`createMockTool` 返回扁平的 `ToolDefinition`，`result` 和 `error` 必须且只能提供一个。将示例中的 `result` 替换为 `error: new Error('offline')`，调用会以 `EXECUTION_FAILED` 失败，原始错误保留在 `cause` 中。`delayMs` 接受 0 到 2,147,483,647 的整数，默认值为 0。取消、超时或销毁实例都会清除延迟计时器。Mock 工具沿用应用工具的注册、Schema 校验和 JSON 转换规则。
