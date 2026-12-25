# Dynamic registration and discovery

Use `listTools()` for an immediate local metadata snapshot. Use `createToolSource()` to observe the current kit or one selected provider.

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

### Observing tools

- `source.tools` starts empty, including when tools already exist. A microtask publishes a frozen array sorted by name. Synchronous changes are batched. A changed set of registrations triggers `change` through `addEventListener` and `onchange`. Failed registrations leave the snapshot intact.
- Each `Tool` has detached flat metadata. Its `execute(input?, options?)` uses the same validation, timeout, cancellation and history as `callTool` and returns the parsed value directly. Unregistering invalidates the handle even if the name is reused. Calls already running continue.
- Aborting `createToolSource({ signal })` empties that source immediately and schedules a final event if it had tools. Registrations and other observers remain active. An already aborted signal creates a permanently empty source. Disposing the kit clears sources silently and rejects pending waits with `DISPOSED`.

### Waiting for tools

`waitForTool(name)` resolves with a handle when the name exists. `waitForToolRemoval(name)` resolves when it is absent. Both check the registry immediately and on each change, so they can observe intermediate states within a batch.

`toolManager.waitForToolsUntil(promise)` and its alias `webmcp.waitForToolsUntil(promise)` return immediately. Each call delays readiness until the promise fulfills, rejects, or reaches the kit's `timeoutMs` (default 1,000 ms). Discovery and execution remain available. `waitForToolsReady()` resolves once all holds have ended, including holds added while waiting. Await the original promise separately to check initialization errors.

All three wait helpers accept a final `{ signal, timeoutMs }` argument. The timeout defaults to the kit timeout. Aborting or timing out a wait rejects it with `ABORTED` or `TIMED_OUT` and leaves initialization running. A wait never adds call history or affects `assertIdle()`.

## Cross-document calls

Set `origin` on both kits. For same-origin access, specify only `target`. Across origins, the [WebMCP two-sided opt-in](https://webmachinelearning.github.io/webmcp/#toolsource) requires the caller to accept the provider and the provider to authorize the caller per tool.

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

Origins match by scheme, host and port. Use HTTPS or HTTP on localhost, 127.0.0.0/8 or [::1]. Wildcards, credentials, paths, queries, fragments and opaque origins raise `INVALID_OPTIONS`. Lists are copied on creation. Unauthorized tools stay hidden. The provider validates, executes and records calls. Disposing either kit clears the source. An old handle cannot call a replacement registration.
