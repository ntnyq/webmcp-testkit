# 工具定义与注解

在所有[目标版本](../guide/targets)中，`webmcp.registrar` 均可注册扁平或嵌套定义。协议入口会校验所选版本的字段位置。下例使用 `latest`。

在 `latest` 和 `chrome-latest` 下，`toolManager.registerTool` 从工具定义顶层读取[注册选项](../guide/targets)。`draft-2026-12-24` 和通用测试接口 `webmcp.registrar.registerTool` 通过第二个参数接收信号和来源列表。 使用 TypeScript 时，带顶层注册选项的工具使用 `InlineToolManagerTool`，需要在新旧快照之间复用的基础定义使用 `ToolManagerTool`。

扁平定义要求提供 `name`、`description` 和 `execute`，输入与输出 Schema 均可省略。`ToolManagerTool` 将 `name` 和 `execute` 放在顶层，其余元数据放在 `naturalLanguageProperties` 中，其中 `description`、`inputSchema` 和 `outputSchema` 必填。两种定义都支持可选的 `title` 和 `annotations`。

```ts
await webmcp.toolManager.registerTool({
  name: 'get-count',
  naturalLanguageProperties: {
    title: '商品数量',
    description: '读取购物车中的商品数量',
    inputSchema: { type: 'object', additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'integer', minimum: 0 } },
      required: ['count'],
    },
    annotations: {
      effectHint: 'none',
      outputTrustHint: 'trusted',
      audienceHint: 'user',
    },
  },
  execute: () => ({ count: 2 }),
})

const result = await webmcp.callTool('get-count')
// result.value → { count: 2 }
```

`listTools()` 对两种定义都返回扁平的元数据副本，保留显式传入的注解，包括旧版布尔字段 `readOnlyHint`、`untrustedContentHint` 和 `consequentialHint`。注解仅描述工具行为。注解取值无效时，注册以 `INVALID_TOOL` 失败。

| 注解              | 取值                                           |
| ----------------- | ---------------------------------------------- |
| `effectHint`      | `unknown`、`none`、`modifies`、`consequential` |
| `outputTrustHint` | `unknown`、`trusted`、`untrusted`              |
| `audienceHint`    | `unknown`、`user`、`developer`                 |

声明 `outputSchema` 后，默认校验 JSON 解析得到的 `result.value`，也支持标量结果。上例若返回 `{ count: -1 }`，调用会以 `INVALID_OUTPUT` 失败，校验问题的路径为 `/count`，关键字为 `minimum`。此时回调已经执行，已有副作用会保留。省略输出 Schema 时，输出只经过 JSON 序列化和解析。

在 `createWebMcpTestkit` 或任一运行器的初始化选项中设置 `validateOutput: false` 可跳过结果校验。注册时仍会编译已声明的输入和输出 Schema，无效 Schema 会导致 `INVALID_SCHEMA`。输入校验和 JSON 序列化仍照常执行。
