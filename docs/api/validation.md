# Validation and JSON boundaries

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
| `INVALID_OUTPUT`                       | Parsed output violates its schema.                                              |
| `EXECUTION_FAILED`                     | Callback or validator failed, or validation returned a non-array value.         |
| `SERIALIZATION_ERROR`                  | Input or output could not cross the JSON boundary.                              |
| `ABORTED` / `TIMED_OUT`                | Invocation cancellation or timeout. `ABORTED` also covers aborted registration. |
| `DISPOSED`                             | The kit was closed or disposed during execution.                                |
| `NO_ACTIVE_TEST` / `OVERLAPPING_TESTS` | Hook accessor used outside an active test, or overlapping hook lifecycles.      |
| `PENDING_CALLS`                        | Calls are still awaiting results.                                               |
