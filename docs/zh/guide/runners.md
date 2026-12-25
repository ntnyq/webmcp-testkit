# 运行器配置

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

matcher 检查元数据、调用记录和挂起状态，不执行工具。导入模块不会自动注册 matcher 或修改浏览器全局对象。

## Node.js Test Runner

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setupWebMcp } from 'webmcp-testkit/node'

test('empty registry', t => {
  const webmcp = setupWebMcp(t, { timeoutMs: 500 })
  assert.deepEqual(webmcp.listTools(), [])
})
```

每个并发子测试都应传入自己的测试上下文。`timeoutMs` 以毫秒为单位。`setupWebMcp(t, { validator, timeoutMs })` 直接返回实例。测试取消时通过 `t.signal` 释放实例，结束时通过 `t.after()` 检查未完成调用并清理注册。参见[购物车示例](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/node/cart.test.ts)。

## Bun Test 和 Rstest

两个入口都通过 `test.extend()` 提供独立的 `webmcp` fixture，支持 `test.concurrent`。使用 `createWebMcpTest({ validator, timeoutMs })` 可覆盖默认的 Ajv 校验器和 1,000 毫秒调用超时。请在对应运行器中显式注册匹配器。

### Bun Test

```ts
import { expect } from 'bun:test'
import { test, webMcpMatchers } from 'webmcp-testkit/bun'

expect.extend(webMcpMatchers)

test.concurrent('empty registry', ({ webmcp }) => {
  expect(webmcp.listTools()).not.toHaveTool('cart.add')
})
```

### Rstest

```ts
import { expect } from '@rstest/core'
import { test, webMcpMatchers } from 'webmcp-testkit/rstest'

expect.extend(webMcpMatchers)

test.concurrent('empty registry', ({ webmcp }) => {
  expect(webmcp.listTools()).not.toHaveTool('cart.add')
})
```

Node.js 和 Bun 均内置测试运行器，表中的 `@types` 包供 TypeScript 使用。若配置了 `compilerOptions.types`，请按需加入 `node` 或 `bun`。参见 [Bun 示例](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/bun/cart.test.ts)和 [Rstest 示例](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/rstest/cart.test.ts)。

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

TypeScript 项目需让现有 transformer 输出 ESM，详见 [Jest ESM 文档](https://jestjs.io/docs/ecmascript-modules)。可运行示例见 [Jest 购物车测试](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/jest/cart.test.mjs)。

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

Mocha 使用相同的 getter 和逐测试清理方式。建议在 `describe` 内调用 setup，使 hook 仅作用于当前套件；Mocha 顶层 hook 会作用于已加载文件中的根套件。可以使用 Node assert 或已有的 Chai，包不绑定断言库。原生 function 测试回调中的 `this.timeout()` 保持可用。参见 [Mocha 购物车示例](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/mocha/cart.test.mjs)和 [Mocha hook 文档](https://mochajs.org/features/hooks/)。

两个 hook 适配器都会在自己的 `afterEach` 中释放实例。依赖工具的业务清理与断言应放在测试内的 `try/finally` 中，在该 hook 前完成。测试外或 teardown 后调用 getter 会抛出 `NO_ACTIVE_TEST`，重叠的 hook 生命周期会抛出 `OVERLAPPING_TESTS`。自定义 validator 与单次调用超时覆盖仍然可用。
