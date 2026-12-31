# WebMCP API targets

Choose the same December target as [eslint-plugin-webmcp](https://webmcp-plugin.ntnyq.dev/targets). The default is `latest`. The package exports `WebMcpTarget`, `WebMcpSnapshot`, `DEFAULT_TARGET` and `TARGET_ALIASES`. Aliases resolve locally and may advance independently on upgrade. Pin a date for reproducibility. Unsupported targets raise `INVALID_OPTIONS`.

| Snapshot                                                                                                                                                                                       | Registration and readiness | Discovery                          | Execution                                 | Result                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ---------------------------------- | ----------------------------------------- | ---------------------------------- |
| [`draft-2026-12-29`](https://github.com/webmachinelearning/webmcp/blob/3fc5d8c627b0d97cdc3ef4bba6110aa69487b97e/index.bs) (`latest`)                                                           | `window.toolManager`       | `new ToolSource(window).tools`     | `tool.execute()`                          | JSON value                         |
| [`draft-2026-12-24`](https://github.com/webmachinelearning/webmcp/blob/33c77fa7c2a20c1fec95dfae0eb287041d5b7980/index.bs)                                                                      | `window.toolManager`       | `new ToolSource(window).tools`     | `tool.execute()`                          | JSON value                         |
| [`draft-2026-12-18`](https://github.com/webmachinelearning/webmcp/blob/2821e35d9e03ddd9185f8eaf8bb76c76a316d9fc/index.bs)                                                                      | `window.toolManager`       | `document.modelContext.getTools()` | `tool.execute()`                          | JSON text                          |
| [`draft-2026-12-10`](https://github.com/webmachinelearning/webmcp/blob/1fb314bc5a3c1acdacc9ee43791354432b897941/index.bs)                                                                      | `document.modelContext`    | `document.modelContext.getTools()` | `document.modelContext.executeTool(tool)` | JSON text                          |
| [`chrome-2026-12-24`](https://github.com/chromium/chromium/blob/ca2a7079c95c81fded0ab5384ff8dc8e03cfcc89/third_party/blink/renderer/core/script_tools/tool_manager_tool.idl) (`chrome-latest`) | `window.toolManager`       | `new ToolSource(window).tools`     | `tool.execute()`                          | JSON value                         |
| [`chrome-2026-12-13`](https://github.com/chromium/chromium/blob/a6707c187d1df5e54edd43d2f8216ab123b7b6e1/third_party/blink/renderer/core/script_tools/model_context.idl)                       | `document.modelContext`    | `document.modelContext.getTools()` | `document.modelContext.executeTool(tool)` | Plain strings, otherwise JSON text |

## Select a contract

Pass `target` to `createWebMcpTestkit`, `installWebMcp` or the setup options for Vitest, Jest, Mocha, Node.js, Bun and Rstest. Read `kit.target` for the resolved date. In core, use `kit.modelContext` and `kit.toolManager` in place of their browser counterparts. Only the receivers in the table are present.

All six test runner adapters infer the registration API from `target`. Omitting it selects the single-argument signature of `latest`. For a target chosen at runtime, check `kit.target` to narrow the available methods before calling them.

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

[Playwright](../guide/browser) uses `test.use({ webmcpMode: 'injected', webmcpTarget: 'chrome-latest' })`. Put each target in its own project to run the same application tests across versions. Native mode uses Chromium's implementation. Leave `webmcpTarget` unset for automatic detection or set it to require specific methods. A missing method raises `INVALID_OPTIONS` during a document operation. The Chrome snapshot pins a development revision, independent of the installed browser version.

## Migrating registration options

On `latest` and `chrome-latest`, `toolManager.registerTool()` reads `signal`, `exposedToOrigins` and `composedUnderAncestorOrigins` from the tool itself. TypeScript accepts one argument. JavaScript ignores a second argument, so a signal there cannot unregister the tool and an origin list there grants no access. Pin `draft-2026-12-24` to keep the two-argument call.

These kits register the same tool independently. Calling `abort()` removes both registrations.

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

## Migrate application code

1. Replace `navigator.modelContext` with the receiver in the table. Call `registerTool` and `waitForToolsUntil(promise)` on the same receiver. Abort the registration signal to remove the tool. Use the original discovered handle. Copies fail with `TypeError`, and a removed or replaced registration fails with `NotFoundError`.
2. On document registration targets use a flat definition. Both schemas are optional. On manager targets keep `name` and `execute` at the top level. When present, [`naturalLanguageProperties`](../api/definitions) requires `description`, `inputSchema` and `outputSchema`. Omitting the dictionary yields an empty description and null schemas on the handle.
3. Through December 18, use `exposedTo` and boolean hints `readOnlyHint`, `untrustedContentHint`, `consequentialHint` and `debugging`. Observe `toolchange` on the document context and `toolactivated` / `toolcancel` on the registration receiver. The latter events carry `toolName`.
4. From December 24 onward, use `exposedToOrigins` and the enum hints `effectHint`, `outputTrustHint` and `audienceHint`. Unspecified fields in an annotation dictionary default to `unknown`. Observe `change` on the source and read the new frozen array each time. The initial array is empty. Aborting the source stops observation.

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

Protocol calls accept a JSON object or array subject to schema validation. Omission supplies `{}`. Callback failures reject with `OperationError` on the text targets. All `ToolSource` snapshots use `ToolExecutionError` with a cloned `cause` when possible and convert an undefined JSON result to `null`.

## Test helpers and simulation limits

Use `kit.registrar` for shared fixtures, including flat definitions. Registry listing, waits, `createToolSource()`, history, manifests and disposal work across targets. `kit.callTool()` keeps its object input, `{ serialized, value }` result and testkit error codes. Helper handles return the parsed value.

The simulator uses JSON and the configured schema validator even for tools without agent metadata. General structured cloning is deferred. Browser discovery is local to the installed document. For explicit providers use [kit sources](../api/discovery) or [Playwright frames](../guide/browser). The simulator validates the syntax of `composedUnderAncestorOrigins` (including a standalone `['*']`). Ancestor composition and browser permissions policy require native testing.
