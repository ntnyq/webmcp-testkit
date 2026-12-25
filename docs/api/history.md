# Call history, matchers and mock tools

Pass `history` to `createWebMcpTestkit` or any runner setup. By default, `getCalls()` retains all invocations and returns only the original fields. Enable payload capture selectively when inputs or results may contain secrets.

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

- `captureInput` saves the JSON input before validation and callback mutations. Calls that fail before input serialization completes have no `input`.
- `captureOutput` saves the parsed `output` of successful calls. Every read returns detached snapshots.
- `captureTiming` adds `startedAt` (Unix milliseconds) and, after settlement, `durationMs`. All three flags default to `false`.
- `maxEntries` accepts a positive safe integer. Only the latest N invocations count toward history assertions, including pending and failed calls. IDs keep increasing. Eviction leaves cancellation, `assertIdle()` and `toBeIdle()` tracking every pending call.

Vitest, Jest, Bun and Rstest share these matchers. Discovery assertions accept the kit or `listTools()`. Metadata matching checks nested object subsets and ordered arrays. Call assertions take the kit. `toHaveCalledToolWith` compares complete JSON inputs, ignoring object key order. If a tool has retained calls but no captured inputs, the assertion throws even with `.not`. Omit the code in `toHaveFailedToolCall(name)` to match any failure. In Node.js and Mocha, use the same history with native assertions.

`createMockTool` returns a flat `ToolDefinition`. Supply exactly one of `result` or `error`. For example, replacing `result` with `error: new Error('offline')` rejects the call with `EXECUTION_FAILED` and preserves the error as `cause`. The optional `delayMs` accepts integers from 0 (default) to 2,147,483,647. Cancellation, timeout and disposal clear the delay timer. Registration, schema validation and JSON conversion follow the same rules as application tools.
