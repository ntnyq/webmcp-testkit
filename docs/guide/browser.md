# Playwright and browser registration

Use the Playwright fixture to invoke tools and verify DOM state. Operations default to the main document. In injected mode you can select a child frame explicitly. Each document has an isolated registry.

## Run a browser test

```sh
pnpm add -D webmcp-testkit @playwright/test@1.66.1
pnpm exec playwright install chromium
```

Save the test as `cart.spec.ts`. Replace the URL with your application. This example assumes that the page registers `add-to-cart` and starts with an empty cart.

```ts
import { expect, test } from 'webmcp-testkit/playwright'

test('adds two items', async ({ page, webmcp }) => {
  await page.goto('https://shop.test/products')
  await webmcp.waitForTool('add-to-cart', { timeoutMs: 3000 })
  const result = await webmcp.callTool('add-to-cart', {
    sku: 'apple',
    quantity: 2,
  })
  expect(result.value).toMatchObject({ success: true })
  await expect(page.getByTestId('cart-count')).toHaveText('2')
})
```

Run `pnpm exec playwright test cart.spec.ts`. Request `webmcp` before navigating. If navigation happens in a `beforeEach` hook, include `webmcp` in that hook's arguments too.

## Select a mode

The default `injected` mode installs the in-memory kit in the current page and before application scripts in subsequent documents. The [target](./targets) defaults to `latest`, installing `window.toolManager`, `window.ToolSource` and `window.ToolExecutionError`. Use `test.use({ webmcpTarget: 'chrome-2026-12-13' })` for `document.modelContext`. The bundle includes Ajv. Schema compilation requires a page policy that allows dynamic code generation. Existing browser APIs prevent installation.

Use `webmcpTarget: 'chrome-latest'` in `injected` mode to test the December 24 Chrome snapshot. The cross-origin example below works on both `latest` and `chrome-latest`. Explicitly selecting this snapshot in native mode requires both `ToolSource` and `Tool.prototype.execute`.

To use Chromium's native registration and execution, put this at file scope before the test.

```ts
test.use({
  webmcpMode: 'native',
  launchOptions: { args: ['--enable-experimental-web-platform-features'] },
})
```

Use a secure context such as HTTPS or localhost. The tested combination is Playwright 1.66.1 and its Chromium 161.0.8219.4 with `window.toolManager`. The adapter observes the [WebMCP CDP domain](https://chromedevtools.github.io/devtools-protocol/tot/WebMCP/), invokes the main frame's exact registration by `toolId` and matches replies by `invocationId`. Chromium handles validation and execution. Missing native support raises `INVALID_OPTIONS` without switching modes. Use the experimental flag only in a dedicated test browser.

## Fixture methods

All four methods are asynchronous.

| Method                             | Result                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `listTools()`                      | Detached metadata sorted by name.                                                                           |
| `waitForTool(name, options?)`      | Polls discovery every 25 ms until the tool appears. Returns metadata.                                       |
| `callTool(name, input?, options?)` | Sends a JSON object once, defaulting to `{}`. Returns `{ value, serialized }`. String results stay strings. |
| `exportManifest()`                 | Version 1 snapshot for [contract comparisons](../api/manifests). Browser IDs are excluded.                  |

Waits and calls accept `{ signal, timeoutMs }` with a 1000 ms default including transport time. Cancellation and timeout reject with `ABORTED` and `TIMED_OUT`. Cancellation requests reach the page's controller or CDP's `cancelInvocation`. Already applied side effects persist. Replacing the main document or closing the page cancels pending operations. Same-document history and fragment changes preserve calls and waits. Discover tools again after a reload. Teardown reports `PENDING_CALLS` for unfinished invocations and releases the page integration.

## Install directly in a browser

For a browser test without Playwright, install before importing the application. Importing the entry alone leaves globals unchanged.

```ts
import { installWebMcp } from 'webmcp-testkit/browser'

const kit = installWebMcp({ timeoutMs: 2000 })
try {
  await import('./app.js')
  await kit.waitForTool('add-to-cart')
  console.log(kit.listTools())
} finally {
  kit.dispose()
}
```

The returned [in-memory kit](../api/) accepts the usual setup options. Installation rejects existing or inherited registration properties. Disposal removes only properties still owned by the kit. Use one installation per document.

The repository's `pnpm test:playwright` command runs [both modes](https://github.com/ntnyq/webmcp-testkit/blob/main/tests/playwright/browser.spec.ts) against intercepted HTTPS pages after `pnpm build`.

## Declarative HTML forms

Direct installation and injected mode observe forms with `toolname` and `tooldescription`. Adding, renaming, editing controls or removing a form updates the registry on DOM mutation delivery. Existing registrations win name conflicts. Chromium handles forms in native mode.

```html
<form
  toolname="search"
  tooldescription="Find products"
  toolautosubmit
>
  <input
    name="query"
    toolparamdescription="Product name"
    required
  />
  <button>Search</button>
</form>
<script>
  document.querySelector('form').addEventListener('submit', event => {
    if (!event.agentInvoked) return
    event.preventDefault()
    event.respondWith(
      Promise.resolve({ query: event.target.elements.query.value }),
    )
  })
</script>
```

```ts
await webmcp.waitForTool('search')
const result = await webmcp.callTool('search', { query: 'apple' })
expect(result.value).toEqual({ query: 'apple' })
```

Injected mode maps named controls to strings, numbers, booleans or enumerations. Multiple selects and checkbox groups accept string arrays. Disabled, hidden, password, file and button controls are excluded.

For checkboxes sharing a name, the array must include the value of every `required` checkbox. If any required value is missing, the call fails with `INVALID_INPUT` and the form stays unchanged. After schema validation the kit fills supplied fields and fires `input` and `change`.

Without `toolautosubmit`, save the call promise, wait for the fields to fill, click Submit and then await the result. During submission call `preventDefault()` before `respondWith()`. Injected mode dispatches a synthetic submit event for automatic submission, suppresses default navigation and returns `null` for an unhandled submission. Only one invocation can use a form at a time.

## Select a child document

For a same-origin frame use `await webmcp.forFrame(frame)` in injected mode. Here the caller at `https://shop.test` invokes a tool registered in a child at `https://cart.test`.

```js
// https://cart.test
await window.toolManager.registerTool({
  name: 'count',
  exposedToOrigins: ['https://shop.test'],
  naturalLanguageProperties: {
    description: 'Cart size',
    inputSchema: {},
    outputSchema: { type: 'integer' },
  },
  execute: () => 2,
})
```

```ts
const frame = page.frame('cart')
if (!frame) throw new Error('Missing cart frame')
const cart = await webmcp.forFrame(frame, {
  fromOrigins: ['https://cart.test'],
})
expect((await cart.callTool('count')).value).toBe(2)
```

The client supports the four document operations above. Unaccepted origins, frames from another page and native mode cause `forFrame` to reject with `INVALID_OPTIONS`. Hidden tools are omitted from lists and manifests and return `TOOL_NOT_FOUND` on invocation. Forms are same-origin only. Document replacement or frame detachment invalidates the client with `DISPOSED`. Select the new document again. See [origin rules](../api/discovery).
