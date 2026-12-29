# Registration and execution

| API                                               | Behavior                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `registrar.registerTool(tool, { signal? })`       | Asynchronously registers a unique tool after metadata and schema checks.                  |
| `listTools()`                                     | Returns defensive metadata copies sorted by name, without `execute`.                      |
| `callTool(name, input?, { signal?, timeoutMs? })` | Validates and executes a tool, returning `{ serialized, value }`. Omitted input is `{}`.  |
| `getCalls()`                                      | By default, returns copies of `{ id, toolName, status, errorCode? }` in invocation order. |
| `assertIdle()`                                    | Throws `PENDING_CALLS` with tool names and invocation IDs if calls are still pending.     |
| `dispose()`                                       | Removes registrations, cancels pending calls, and permanently closes the kit. Idempotent. |

Tool names contain 1–128 ASCII letters, digits, underscores, dots, or hyphens. Supplied descriptions must contain non-whitespace text. Duplicate or invalid registrations reject without replacing an existing tool.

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
