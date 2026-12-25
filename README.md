# webmcp-testkit

[![CI](https://github.com/ntnyq/webmcp-testkit/actions/workflows/ci.yml/badge.svg)](https://github.com/ntnyq/webmcp-testkit/actions/workflows/ci.yml)
[![NPM VERSION](https://img.shields.io/npm/v/webmcp-testkit.svg)](https://www.npmjs.com/package/webmcp-testkit)
[![LICENSE](https://img.shields.io/github/license/ntnyq/webmcp-testkit.svg)](https://github.com/ntnyq/webmcp-testkit/blob/main/LICENSE)

Deterministic tests for WebMCP tools: register application callbacks, validate inputs, execute tools, and inspect their lifecycle with Vitest, Jest, or Mocha.

[中文文档](./README.zh-CN.md)

- A separate registry and call history for every test; Vitest also supports `test.concurrent`.
- Strict JSON Schema 2020-12 validation before application callbacks run.
- JSON input/output boundaries, structured errors, cancellation, and timeouts.
- Automatic fixture cleanup and diagnostics for calls still pending at teardown.
- Explicit metadata matchers that never execute tools.

Supports **Vitest 5**, **Jest 30.5.1+ (30.x)**, and **Mocha 12**. The core has no test runner imports. This package tests injected application tools in memory; native browser WebMCP, global installation, and declarative forms remain future work.

## Install

```sh
pnpm add -D webmcp-testkit vitest
```

Requires Node.js **22.18.0 or later** and ESM. Install the dependencies for the integration you use:

| Integration         | Install as dev dependencies                | API                                                         |
| ------------------- | ------------------------------------------ | ----------------------------------------------------------- |
| Vitest 5            | `webmcp-testkit vitest`                    | `test`, `createWebMcpTest`, `webMcpMatchers` from `/vitest` |
| Jest 30.5.1+ (30.x) | `webmcp-testkit jest @jest/globals expect` | `setupWebMcp`, `webMcpMatchers` from `/jest`                |
| Mocha 12            | `webmcp-testkit mocha`                     | `setupWebMcp` from `/mocha`                                 |

Runner dependencies are optional peers; importing one adapter does not load another runner. Jest's `expect` package provides matcher types; keep it and `@jest/globals` on the same version as Jest. Ajv is a runtime dependency used by all default integrations. Mocha TypeScript tests can install `@types/mocha` separately.

## Quick start

```ts
import { test } from 'webmcp-testkit/vitest'

test('registers and executes a tool', async ({ webmcp, expect }) => {
  await webmcp.registrar.registerTool({
    name: 'greet',
    description: 'Greet a person by name',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', minLength: 1 } },
      required: ['name'],
      additionalProperties: false,
    },
    execute(input) {
      return { message: `Hello, ${input['name']}!` }
    },
  })

  const result = await webmcp.callTool('greet', { name: 'Ada' })
  expect(result.value).toEqual({ message: 'Hello, Ada!' })
  await expect(webmcp.callTool('greet', { name: 42 })).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  })
})
```

In application tests, pass `webmcp.registrar` to the application's registration function so tests execute real business logic. See the [cart registration](./examples/cart.ts) and [cart tests](./examples/cart.test.ts) for state changes, invalid inputs, unmounting, and concurrent tests. The port exposes only `registerTool`; it is not a complete native `ModelContext` implementation.

## Vitest fixtures and matchers

Import `test` from `webmcp-testkit/vitest` and destructure `webmcp` in the test callback. The fixture is lazy and scoped to one test. Its registry and history are automatically disposed after the test. Use the context's `expect` in concurrent tests.

Configure the default call timeout or supply a synchronous validator:

```ts
import { createWebMcpTest } from 'webmcp-testkit/vitest'

export const test = createWebMcpTest({ timeoutMs: 500 })
```

The returned test API supports Vitest's `extend`, `concurrent`, and parameterized tests. A custom validator is shared by tests created by that factory and must keep per-schema validation state independent.

Register the optional matcher explicitly in a setup file:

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

For TypeScript, configure your existing transformer to emit ESM. These settings follow [Jest's ESM guide](https://jestjs.io/docs/ecmascript-modules). See the [runnable Jest example](./examples/jest/cart.test.mjs).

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

Mocha uses the same getter and per-test hook lifecycle as Jest. Call setup inside `describe` to scope hooks to that suite; top-level Mocha hooks apply to the root suite across loaded files. Node assert and existing Chai assertions both work; the adapter does not install an assertion library. Native Mocha `this.timeout()` remains available in function callbacks. See the [runnable Mocha example](./examples/mocha/cart.test.mjs) and [Mocha hook documentation](https://mochajs.org/features/hooks/).

For both hook adapters, the kit is released in the adapter's `afterEach`. Perform tool-dependent cleanup and assertions inside the test's `try/finally`, before that hook runs. The getter throws `NO_ACTIVE_TEST` before setup or after teardown; overlapping lifecycle calls throw `OVERLAPPING_TESTS`. Custom validators and per-call timeout overrides work as in the core.

## Registration and execution

| API                                               | Behavior                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `registrar.registerTool(tool, { signal? })`       | Asynchronously registers a unique tool after metadata and schema checks.                  |
| `listTools()`                                     | Returns defensive metadata copies sorted by name, without `execute`.                      |
| `callTool(name, input?, { signal?, timeoutMs? })` | Validates and executes a tool, returning `{ serialized, value }`. Omitted input is `{}`.  |
| `getCalls()`                                      | Returns copies of `{ id, toolName, status, errorCode? }` in invocation order.             |
| `assertIdle()`                                    | Throws `PENDING_CALLS` with tool names and invocation IDs if calls are still pending.     |
| `dispose()`                                       | Removes registrations, cancels pending calls, and permanently closes the kit. Idempotent. |

Tool names contain 1–128 ASCII letters, digits, underscores, dots, or hyphens. Descriptions must contain non-whitespace text. Optional metadata includes `title`, `inputSchema`, and boolean annotations: `readOnlyHint`, `untrustedContentHint`, and `consequentialHint`. Duplicate or invalid registrations reject without replacing an existing tool.

Registration and execution have independent lifetimes:

```ts
const registration = new AbortController()
await webmcp.registrar.registerTool(tool, { signal: registration.signal })

// Cancel one invocation without removing the tool.
const execution = new AbortController()
const pending = webmcp.callTool(tool.name, input, {
  signal: execution.signal,
  timeoutMs: 250,
})
const assertion = expect(pending).rejects.toMatchObject({ code: 'ABORTED' })
execution.abort()
await assertion

// On component unmount: remove the tool; existing calls can still finish.
registration.abort()
```

The callback receives `(input, { signal })`. Always await calls, including rejected calls after cancellation or disposal. The default call timeout is **1,000 ms**; overrides must be integers between 1 and 2,147,483,647. Timers follow `vi.useFakeTimers()`. Attach a rejection assertion before advancing fake time.

Cancellation stops waiting and aborts the callback signal. Callbacks must cooperate to stop their own work; synchronous blocking work cannot be interrupted, and existing side effects cannot be undone. Unregistering a tool does not abort an invocation that has already started. A late callback result cannot change a cancelled call's final status.

Fixture teardown reports pending calls and still disposes the kit. Test cancellation also disposes it. Teardown does not require an empty registry: tests about component unmounting should explicitly assert that tools disappear. Disposal preserves call history and leaves `listTools()` empty. Promise cleanup finishes in microtasks; await cancelled calls before asserting idle.

## Validation and JSON boundaries

The default Ajv adapter uses strict JSON Schema 2020-12, reports all errors, and disables coercion, defaults, and additional-property removal. Schemas compile during registration. Local `$ref` and `$defs` work; remote references, custom formats, and asynchronous schemas are unsupported and reject registration. Each compilation gets a separate Ajv instance, so repeated `$id` values in different tools do not conflict.

Inputs cross `JSON.stringify` / `JSON.parse` and must become an object. Outputs cross the same boundary exactly once. Callbacks cannot mutate the caller's input object, and returned values do not expose callback-owned references.

- `{ ok: true }` becomes `{ serialized: '{"ok":true}', value: { ok: true } }`.
- A string containing JSON remains a string in `value`; it is not decoded again.
- Top-level `undefined`, BigInt, and cyclic values fail serialization.
- Ordinary JSON behavior applies: object `undefined` fields disappear, `NaN` becomes `null`, and `toJSON()` runs.
- `{ isError: true }` is a successful business result, not an execution exception.

`ToolCallResult.value` is `unknown`. Narrow or parse it before using it in typed application code. The kit does not infer a result type from a runtime tool name or require MCP result envelopes.

Errors are `WebMcpTestkitError` instances with a `code`, preserved `cause`, and an `issues` array. Validation issues contain a JSON Pointer `path`, `keyword`, and `message`.

| Code                                   | Meaning                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| `INVALID_OPTIONS`                      | Missing core validator, invalid timeout, signal, or unreadable call options.    |
| `INVALID_TOOL` / `DUPLICATE_TOOL`      | Invalid metadata or an occupied name.                                           |
| `INVALID_SCHEMA`                       | Invalid, unserializable, or unsupported schema.                                 |
| `TOOL_NOT_FOUND`                       | The requested name is not registered.                                           |
| `INVALID_INPUT`                        | Input is not an object or violates its schema.                                  |
| `EXECUTION_FAILED`                     | Callback or validator failed, or validation returned a non-array value.         |
| `SERIALIZATION_ERROR`                  | Input or output could not cross the JSON boundary.                              |
| `ABORTED` / `TIMED_OUT`                | Invocation cancellation or timeout. `ABORTED` also covers aborted registration. |
| `DISPOSED`                             | The kit was closed or disposed during execution.                                |
| `NO_ACTIVE_TEST` / `OVERLAPPING_TESTS` | Hook accessor used outside an active test, or overlapping hook lifecycles.      |
| `PENDING_CALLS`                        | Calls are still awaiting results.                                               |

## Independent core

```ts
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const webmcp = createWebMcpTestkit({ validator: createAjvValidator() })
try {
  // Register and call application tools.
} finally {
  webmcp.dispose()
}
```

The core requires an explicit `SchemaValidator`. Its `compile(schema)` method synchronously returns a function that validates without mutating input and returns an empty issue array on success. It must throw for unsupported schemas. A validator that returns a Promise or another non-array value fails the call with `EXECUTION_FAILED` before the callback runs. This is the extension boundary for validation libraries; future test runner adapters can manage the same core lifecycle without changing application registration code.

## Scope and development

The registration port follows the design's [fixed WebMCP draft revision](https://github.com/webmachinelearning/webmcp/blob/50c4b7fd6c4402731271649bc544b662b061ed44/index.bs). Its validation policy and convenience APIs are testkit contracts, not a browser conformance claim. See [architecture and roadmap](./docs/architecture.md) for the boundaries.

```sh
pnpm install --frozen-lockfile
pnpm release:check
```

`release:check` checks formatting and lint, builds ESM and declaration outputs, typechecks, runs all three test runners, and verifies the packed file list in an isolated consumer. Tests import the built package exports, so run `pnpm build` before standalone `pnpm test` or `pnpm typecheck` after source changes. Use `pnpm dev` to rebuild while developing.

Package checks cover core imports without any test runner installed in the consumer, public declarations for all integrations, and intentional failures that verify cleanup. Jest and Mocha checks exercise pending calls, assertion failures, and runner timeouts. CI runs all three suites on Node 22, 24, and 26 across Linux, macOS, and Windows. Browser environments and other runner major versions are not currently verified. Run a single suite with `pnpm test:vitest`, `pnpm test:jest`, or `pnpm test:mocha`.

## License

[MIT](./LICENSE) License © 2026-PRESENT [ntnyq](https://github.com/ntnyq)
