<div align="center">

<img src="./docs/public/logo.svg" width="120" alt="webmcp-testkit" />

# webmcp-testkit

[![CI](https://github.com/ntnyq/webmcp-testkit/actions/workflows/ci.yml/badge.svg)](https://github.com/ntnyq/webmcp-testkit/actions/workflows/ci.yml)
[![NPM VERSION](https://img.shields.io/npm/v/webmcp-testkit.svg)](https://www.npmjs.com/package/webmcp-testkit)
[![LICENSE](https://img.shields.io/github/license/ntnyq/webmcp-testkit.svg)](https://github.com/ntnyq/webmcp-testkit/blob/main/LICENSE)

Deterministic tests for WebMCP tools: register application callbacks, validate inputs, execute tools, and inspect their lifecycle with Vitest, Jest, Mocha, Node.js, Bun, or Rstest.

[Documentation](https://webmcp-testkit.ntnyq.dev) · [简体中文](./README.zh-CN.md)

</div>

- A separate registry and call history for every test. Vitest, Bun and Rstest support `test.concurrent`, and Node.js supports concurrent subtests.
- Strict JSON Schema 2020-12 validation for inputs and declared outputs.
- JSON input/output boundaries, structured errors, cancellation, and timeouts.
- Automatic fixture cleanup and diagnostics for calls still pending at teardown.
- Explicit discovery and call matchers that never execute tools.

Supports **Vitest 5**, **Jest 30.5.1+ (30.x)**, **Mocha 12**, **Node.js Test Runner**, **Bun 1.5+** and **Rstest 1**. The core has no test runner imports. For browser tests, use [Playwright](https://webmcp-testkit.ntnyq.dev/guide/browser) with an injected registry or native Chromium WebMCP.

## Install

```sh
pnpm add -D webmcp-testkit vitest
```

Requires Node.js `^22.18.0 || ^24.11.0 || >=26.0.0` and ESM. See the [installation guide](https://webmcp-testkit.ntnyq.dev/guide/) for other runners.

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

In application tests, pass `webmcp.registrar` to the application's registration function so tests execute real business logic. See the [cart registration](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/cart.ts) and [cart tests](https://github.com/ntnyq/webmcp-testkit/blob/main/examples/cart.test.ts) for state changes, invalid inputs, unmounting, and concurrent tests.

## API targets

Match [eslint-plugin-webmcp](https://webmcp-plugin.ntnyq.dev/targets) with `target` in core, runner setup or `installWebMcp()`. The default `latest` selects `draft-2026-12-29` (`window.toolManager` and `ToolSource`). `chrome-latest` selects `chrome-2026-12-24` with the same APIs. Put registration options on the tool itself for both targets. Pin `draft-2026-12-24` to pass options as a second argument. Pin `chrome-2026-12-13` for `document.modelContext`. Pin `draft-2026-12-18` or `draft-2026-12-10` for earlier drafts. Read `kit.target` for the resolved snapshot. Playwright uses `webmcpTarget`. See the [matrix and migration guide](https://webmcp-testkit.ntnyq.dev/guide/targets).

## Browser tests

Install `@playwright/test@1.66.1` and run `pnpm exec playwright install chromium`. Import `test` and `expect` from `webmcp-testkit/playwright`. The `webmcp` fixture injects a registry before navigation by default. Select `webmcpMode: 'native'` with the [Chromium launch settings](https://webmcp-testkit.ntnyq.dev/guide/browser) to execute native tools. For direct installation, call `installWebMcp()` from `webmcp-testkit/browser` and dispose the returned kit after the test.

Injected mode discovers forms with `toolname` and `tooldescription`. Select a same-origin child document with `await webmcp.forFrame(frame)`. Cross-origin calls require provider consent via `exposedToOrigins` and caller consent via `fromOrigins`. Test the same rules in memory with [`createToolSource({ target, fromOrigins })`](https://webmcp-testkit.ntnyq.dev/api/discovery).

## Documentation

- [Getting started](https://webmcp-testkit.ntnyq.dev/guide/)
- [Test runners](https://webmcp-testkit.ntnyq.dev/guide/runners)
- [Cart examples](https://webmcp-testkit.ntnyq.dev/guide/examples)
- [API reference](https://webmcp-testkit.ntnyq.dev/api/)
- [Development](https://webmcp-testkit.ntnyq.dev/contributing/)
- [Architecture and roadmap](https://webmcp-testkit.ntnyq.dev/contributing/architecture)

## License

[MIT](./LICENSE) License © 2026-PRESENT [ntnyq](https://github.com/ntnyq)
