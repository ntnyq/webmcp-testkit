# webmcp-testkit

用于 WebMCP 工具的确定性测试包。支持 **Vitest 5**、**Jest 30.5.1+（30.x）** 和 **Mocha 12**：每个测试拥有独立的工具注册表和调用记录，可以验证输入契约、业务副作用、取消、超时和卸载行为。

[English / 完整 API](./README.md)

## 安装

```sh
pnpm add -D webmcp-testkit vitest
```

运行环境为 Node.js 22.18.0 及以上，使用 ESM。按需安装对应运行器：

| 集成                 | 开发依赖                                   | 入口                    |
| -------------------- | ------------------------------------------ | ----------------------- |
| Vitest 5             | `webmcp-testkit vitest`                    | `webmcp-testkit/vitest` |
| Jest 30.5.1+（30.x） | `webmcp-testkit jest @jest/globals expect` | `webmcp-testkit/jest`   |
| Mocha 12             | `webmcp-testkit mocha`                     | `webmcp-testkit/mocha`  |

运行器相关依赖均为可选 peer dependency，不会因为导入一个集成而加载另一个运行器。Jest 的 `expect` 提供 matcher 类型，请保持它和 `@jest/globals` 与 Jest 版本一致。Ajv 是默认集成共用的运行时依赖。Mocha 的 TypeScript 测试可另装 `@types/mocha`。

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

实际应用中，把 `webmcp.registrar` 注入业务注册函数，让测试调用真实业务逻辑。参见[购物车注册示例](./examples/cart.ts)和[购物车测试](./examples/cart.test.ts)，包括输入校验、状态变化、组件卸载和同名工具并发隔离。

## Vitest 接入

从 `webmcp-testkit/vitest` 导入 `test`，在测试回调中解构 `webmcp`。fixture 按需创建，每个测试结束后自动清理；支持 `test.concurrent`，并发测试使用测试上下文提供的 `expect`。

自定义默认超时或 validator：

```ts
import { createWebMcpTest } from 'webmcp-testkit/vitest'

export const test = createWebMcpTest({ timeoutMs: 500 })
```

返回的 `test` 可以继续 `.extend()` 添加业务 fixture。自定义 validator 会由该工厂创建的测试共享，因此它必须保持每份 Schema 的校验状态独立。

使用 `toHaveTool` 时，在 setup 文件中显式注册：

```ts
// tests/setup.ts
import { expect } from 'vitest'
import { webMcpMatchers } from 'webmcp-testkit/vitest'

expect.extend(webMcpMatchers)
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { setupFiles: ['./tests/setup.ts'] },
})
```

```ts
expect(webmcp.listTools()).toHaveTool('cart.add')
expect(webmcp.listTools()).not.toHaveTool('cart.remove')
```

matcher 只读取元数据，不执行工具。导入模块不会自动注册 matcher 或修改浏览器全局对象。

## Jest 接入

```sh
pnpm add -D webmcp-testkit jest @jest/globals expect
```

```js
// tools.test.mjs
import { expect, test } from '@jest/globals'
import { setupWebMcp, webMcpMatchers } from 'webmcp-testkit/jest'

expect.extend(webMcpMatchers)
const getWebMcp = setupWebMcp({ timeoutMs: 500 })

test('调用工具', async () => {
  const webmcp = getWebMcp()
  await webmcp.registrar.registerTool({
    name: 'ping',
    description: '检查应用响应',
    execute: () => ({ ok: true }),
  })
  expect(webmcp.listTools()).toHaveTool('ping')
  expect((await webmcp.callTool('ping')).value).toEqual({ ok: true })
})
```

包采用 ESM，Jest 配置示例：

```js
// jest.config.mjs
export default {
  testEnvironment: 'node',
  testMatch: ['**/*.test.mjs'],
  transform: {},
}
```

```sh
node --experimental-vm-modules node_modules/jest/bin/jest.js
```

TypeScript 项目需让现有 transformer 输出 ESM，详见 [Jest ESM 文档](https://jestjs.io/docs/ecmascript-modules)。可运行示例见 [Jest 购物车测试](./examples/jest/cart.test.mjs)。

`setupWebMcp()` 在当前套件注册 `beforeEach` / `afterEach` 并返回 getter。定义测试套件时调用 setup，在测试或之后注册的 `beforeEach` 内调用 getter，每个测试会获得新实例。继续使用 Jest 原生的 `test.each`、`only`、`skip`。

这套 hook 接口仅支持套件内串行测试，**不要在 `test.concurrent` 中使用该 getter**。Vitest 的 fixture 仍支持并发。运行器超时后，`afterEach` 也会清理实例；建议工具调用超时小于整个测试的超时，以便先获得工具级诊断。

## Mocha 接入

```sh
pnpm add -D webmcp-testkit mocha
```

```js
// tools.test.mjs
import assert from 'node:assert/strict'
import { describe, it } from 'mocha'
import { setupWebMcp } from 'webmcp-testkit/mocha'

describe('应用工具', () => {
  const getWebMcp = setupWebMcp({ timeoutMs: 500 })

  it('调用工具', async () => {
    const webmcp = getWebMcp()
    await webmcp.registrar.registerTool({
      name: 'ping',
      description: '检查应用响应',
      execute: () => ({ ok: true }),
    })
    assert.deepEqual((await webmcp.callTool('ping')).value, { ok: true })
  })
})
```

```sh
pnpm exec mocha 'test/**/*.test.mjs'
```

Mocha 使用相同的 getter 和逐测试清理方式。建议在 `describe` 内调用 setup，使 hook 仅作用于当前套件；Mocha 顶层 hook 会作用于已加载文件中的根套件。可以使用 Node assert 或已有的 Chai，包不绑定断言库。原生 function 测试回调中的 `this.timeout()` 保持可用。参见 [Mocha 购物车示例](./examples/mocha/cart.test.mjs)和 [Mocha hook 文档](https://mochajs.org/features/hooks/)。

两个 hook 适配器都会在自己的 `afterEach` 中释放实例。依赖工具的业务清理与断言应放在测试内的 `try/finally` 中，在该 hook 前完成。测试外或 teardown 后调用 getter 会抛出 `NO_ACTIVE_TEST`，重叠的 hook 生命周期会抛出 `OVERLAPPING_TESTS`。自定义 validator 与单次调用超时覆盖仍然可用。

## 核心 API

| API                                               | 行为                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| `registrar.registerTool(tool, { signal? })`       | 校验元数据和 Schema 后注册工具，返回 Promise。重名注册失败并保留原工具。 |
| `listTools()`                                     | 按名称排序的元数据副本，不包含执行回调。                                 |
| `callTool(name, input?, { signal?, timeoutMs? })` | 校验并执行工具，返回 `{ serialized, value }`；省略输入时使用 `{}`。      |
| `getCalls()`                                      | 按调用顺序返回 `{ id, toolName, status, errorCode? }` 的副本。           |
| `assertIdle()`                                    | 存在 pending 调用时抛出包含工具名和调用 ID 的诊断错误。                  |
| `dispose()`                                       | 注销工具、取消 pending 调用并永久关闭实例；可重复调用。                  |

注册 signal 的 abort 只注销工具，已开始的调用可以继续。调用 signal 的 abort 只取消该次调用；回调通过第二参数 `{ signal }` 感知取消。每次调用默认超时 1,000 毫秒，支持覆盖；取值必须是 1 到 2,147,483,647 的整数。超时使用普通计时器，可以通过 `vi.useFakeTimers()` 控制。

取消是协作式的：testkit 会结束等待，但无法回滚已有副作用，也无法强行中断忽略 signal 的异步工作或同步阻塞代码。取消后的迟到结果不会改变调用终态。

fixture 结束时若调用仍未完成，会报告 `PENDING_CALLS`，同时保证清理。请始终 await 调用及取消后的失败结果。正常测试可以让 fixture 自动注销工具；针对组件卸载的测试应主动断言工具消失。

## Schema、序列化与错误

默认 `/ajv` 使用严格 JSON Schema 2020-12：不转换输入类型、不补默认值、不删除额外字段。Schema 在注册时编译，调用业务回调前校验输入。支持本地 `$ref` 和 `$defs`；远程引用、自定义 format、异步 Schema 会显式失败。各次注册使用独立编译器，不共享 `$id` 命名空间。

输入和输出分别经历一次 JSON 序列化及解析；输入必须解析为对象。回调修改输入不会污染测试传入的对象，输出也不会暴露回调持有的对象引用。JSON 字符串不会被二次解析。顶层 `undefined`、BigInt、循环引用会导致 `SERIALIZATION_ERROR`；嵌套的 `undefined`、`NaN` 和 `toJSON()` 使用普通 JSON 语义。

`ToolCallResult.value` 保留为 `unknown`，使用前需自行缩窄或解析。工具可以返回普通 JSON，无需 MCP 结果信封；`{ isError: true }` 是正常返回的业务结果。

错误统一使用 `WebMcpTestkitError`，提供 `code`、原始 `cause` 和结构化 `issues`。输入校验 issue 含 JSON Pointer `path`、`keyword`、`message`。完整错误码见 [英文 API 表](./README.md#validation-and-json-boundaries)。

## 独立核心与后续扩展

```ts
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const webmcp = createWebMcpTestkit({ validator: createAjvValidator() })
try {
  // 注册并调用应用工具。
} finally {
  webmcp.dispose()
}
```

核心入口不导入任何测试运行器或 Ajv，必须显式传入 `SchemaValidator`。校验函数必须同步返回问题数组，校验通过时返回空数组。返回 Promise 或其他非数组值会导致调用以 `EXECUTION_FAILED` 失败，工具回调不会执行。传入无效的 `signal` 或读取调用选项失败时会返回 `INVALID_OPTIONS`。Vitest、Jest 和 Mocha共用同一个核心，业务注册接口不需要变化。

当前范围是内存工具测试，不包括原生浏览器 WebMCP、全局安装器、声明式表单。设计沿用[固定 WebMCP 草案版本](https://github.com/webmachinelearning/webmcp/blob/50c4b7fd6c4402731271649bc544b662b061ed44/index.bs)；这里的便利 API 与校验策略属于 testkit 契约，不代表浏览器标准符合性。详见[架构与后续计划](./docs/architecture.md)。

## 开发与验证

```sh
pnpm install --frozen-lockfile
pnpm release:check
```

检查包含格式、lint、构建、类型、三个运行器的测试，以及独立消费目录的包验证。包验证还覆盖 pending 调用、原始断言失败和运行器超时后的清理。测试从构建后的 package exports 导入；修改源码后，单独执行测试或类型检查前先运行 `pnpm build`，也可用 `pnpm dev` 持续构建。

CI 配置了 Node 22、24、26 与 Linux、macOS、Windows 的测试矩阵。浏览器环境与其他运行器大版本尚未验证。可以通过 `pnpm test:vitest`、`pnpm test:jest`、`pnpm test:mocha` 单独运行对应测试。

## 许可证

[MIT](./LICENSE) © 2026-PRESENT [ntnyq](https://github.com/ntnyq)
