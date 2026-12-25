# 工具契约快照与兼容性检测

注册完成后调用 `webmcp.exportManifest()`。如果工具异步初始化，先执行 `await webmcp.waitForToolsReady()`。返回的 `ToolManifest` 结构为 `{ version: 1, tools }`。每次导出都会复制扁平元数据，按名称排列工具，递归排序对象键并保留数组顺序。快照不包含执行回调、调用记录和运行时状态。

```ts
import { diffToolManifests } from 'webmcp-testkit'
import { test } from 'webmcp-testkit/vitest'

test('preserves the lookup contract', async ({ webmcp, expect }) => {
  const tool = { name: 'lookup', description: 'Find a record' }
  const previous = {
    version: 1,
    tools: [{ ...tool, inputSchema: { type: 'object' } }],
  } as const

  await webmcp.registrar.registerTool({
    ...tool,
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer' } },
    },
    execute: () => [],
  })

  const current = webmcp.exportManifest()
  const changes = diffToolManifests(previous, current)
  expect(changes.breaking).toEqual([])
  expect(changes.nonBreaking[0]?.path).toBe('/inputSchema/properties/limit')
  expect(current).toMatchSnapshot()
})
```

在 CI 中，可将 `JSON.stringify(current, null, 2)` 保存为基准文件，解析后作为第一个参数传入，审核变更后再更新基准。核心包不读写文件。工具重名或快照版本不受支持时会抛出 `TypeError`。

`diffToolManifests(previous, current)` 返回的 `ToolManifestDiff` 包含三组数组。每条 `ToolManifestChange` 包含工具名 `tool`、操作类型 `kind`（`added`、`removed`、`changed`）、变更前后的值 `before` 和 `after`，以及相对工具对象的 JSON Pointer 路径 `path`。空路径表示整个工具，缺失的值为 `undefined`。

| 分类          | 示例                                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `breaking`    | 删除工具或已声明字段、新增必填输入、缩小输入枚举范围、移除输出 Schema 或取消输出字段的必填要求、扩大输出类型范围、旧输出 Schema 禁止额外字段时新增输出字段 |
| `nonBreaking` | 新增工具或可选输入字段、修改标题或描述、扩大输入类型范围、缩小输出枚举范围                                                                                 |
| `warnings`    | 修改注解或需要人工复核的约束，包括 `$ref`、`anyOf` 和 `pattern`                                                                                            |

工具名区分大小写，改名会产生一条删除记录和一条新增记录。比较时会递归检查 `properties`、`items` 和 `additionalProperties`，检查常见的数值、长度和数量限制，并忽略 `required`、`enum` 和联合类型中的顺序变化。规则按关键字独立判断，多个约束之间的相互影响需要人工复核。例如，在上例的 `required` 中加入 `limit` 后，`/inputSchema/required` 会被标记为破坏性变更。
