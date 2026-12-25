# Test runners

## Vitest fixtures and matchers

Import `test` from `webmcp-testkit/vitest` and destructure `webmcp` in the test callback. The fixture is lazy and scoped to one test. Its registry and history are automatically disposed after the test. Use the context's `expect` in concurrent tests.

Configure the default call timeout or supply a synchronous validator:

```ts
import { createWebMcpTest } from 'webmcp-testkit/vitest'

export const test = createWebMcpTest({ timeoutMs: 500 })
```

The returned test API supports Vitest's `extend`, `concurrent`, and parameterized tests. A custom validator is shared by tests created by that factory and must keep per-schema validation state independent.

Register the optional matchers explicitly in a setup file:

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

Importing `/vitest` includes matcher type augmentation but does not call `expect.extend` or install browser globals. `toHaveTool` receives the metadata array returned by `listTools()` and checks names without invoking callbacks.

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

Pass each concurrent subtest its own context. `setupWebMcp(t, { validator, timeoutMs })` returns the kit directly. It listens to `t.signal` for cancellation and uses `t.after()` to check pending calls and dispose the kit. See the [cart example](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/node/cart.test.ts).

## Bun Test and Rstest

Both adapters use `test.extend()` to provide an isolated `webmcp` fixture, including in `test.concurrent`. Use `createWebMcpTest({ validator, timeoutMs })` to override Ajv and the 1,000 ms call timeout. Register matchers explicitly with the corresponding runner.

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

Node.js and Bun include their test runners. The listed `@types` packages are for TypeScript. If you set `compilerOptions.types`, include `node` or `bun` as appropriate. See the [Bun](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/bun/cart.test.ts) and [Rstest](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/rstest/cart.test.ts) cart examples.

## Jest

```sh
pnpm add -D webmcp-testkit jest @jest/globals expect
```

```js
// tools.test.mjs
import { expect, test } from '@jest/globals'
import { setupWebMcp, webMcpMatchers } from 'webmcp-testkit/jest'

expect.extend(webMcpMatchers)
const getWebMcp = setupWebMcp({ timeoutMs: 500 })

test('executes an application tool', async () => {
  const webmcp = getWebMcp()
  await webmcp.registrar.registerTool({
    name: 'ping',
    description: 'Check the application response',
    execute: () => ({ ok: true }),
  })
  expect(webmcp.listTools()).toHaveTool('ping')
  expect((await webmcp.callTool('ping')).value).toEqual({ ok: true })
})
```

Use an ESM Jest configuration, for example:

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

For TypeScript, configure your existing transformer to emit ESM. These settings follow [Jest's ESM guide](https://jestjs.io/docs/ecmascript-modules). See the [runnable Jest example](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/jest/cart.test.mjs).

`setupWebMcp()` registers `beforeEach` and `afterEach` in the current suite and returns a getter. Call setup while defining a suite or test file, then call the getter inside a test or a later `beforeEach`. Each test gets a new kit. Native `test.each`, `test.only`, and `test.skip` remain unchanged.

This hook integration supports **sequential tests within a suite**. Do not use its getter in `test.concurrent`; use Vitest's fixture integration for that pattern. Hooks dispose the kit when the runner reports a timeout even if the test's promise never finishes. Keep the testkit call timeout below the runner timeout for more precise tool diagnostics.

## Mocha

```sh
pnpm add -D webmcp-testkit mocha
```

```js
// tools.test.mjs
import assert from 'node:assert/strict'
import { describe, it } from 'mocha'
import { setupWebMcp } from 'webmcp-testkit/mocha'

describe('application tools', () => {
  const getWebMcp = setupWebMcp({ timeoutMs: 500 })

  it('executes an application tool', async () => {
    const webmcp = getWebMcp()
    await webmcp.registrar.registerTool({
      name: 'ping',
      description: 'Check the application response',
      execute: () => ({ ok: true }),
    })
    assert.deepEqual((await webmcp.callTool('ping')).value, { ok: true })
  })
})
```

```sh
pnpm exec mocha 'test/**/*.test.mjs'
```

Mocha uses the same getter and per-test hook lifecycle as Jest. Call setup inside `describe` to scope hooks to that suite; top-level Mocha hooks apply to the root suite across loaded files. Node assert and existing Chai assertions both work; the adapter does not install an assertion library. Native Mocha `this.timeout()` remains available in function callbacks. See the [runnable Mocha example](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/mocha/cart.test.mjs) and [Mocha hook documentation](https://mochajs.org/features/hooks/).

For both hook adapters, the kit is released in the adapter's `afterEach`. Perform tool-dependent cleanup and assertions inside the test's `try/finally`, before that hook runs. The getter throws `NO_ACTIVE_TEST` before setup or after teardown; overlapping lifecycle calls throw `OVERLAPPING_TESTS`. Custom validators and per-call timeout overrides work as in the core.
