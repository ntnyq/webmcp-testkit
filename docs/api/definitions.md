# Tool definitions and annotations

Use `webmcp.registrar` for flat or nested fixtures on any [target](../guide/targets). The protocol receivers enforce the selected layout. The example uses `latest`.

On `latest` and `chrome-latest`, `toolManager.registerTool` reads [registration options](../guide/targets) from the tool itself. The `draft-2026-12-24` snapshot and the shared `webmcp.registrar.registerTool` helper take the signal and origin list as a second argument. In TypeScript, use `InlineToolManagerTool` for inline options and `ToolManagerTool` for definitions shared across snapshots.

A flat definition requires `name`, `description` and `execute`. Both schemas are optional. In a `ToolManagerTool`, keep `name` and `execute` at the top level and put all metadata in `naturalLanguageProperties`. These properties require `description`, `inputSchema` and `outputSchema`. Both forms support optional `title` and `annotations`.

```ts
await webmcp.toolManager.registerTool({
  name: 'get-count',
  naturalLanguageProperties: {
    title: 'Count',
    description: 'Read the number of items in the cart',
    inputSchema: { type: 'object', additionalProperties: false },
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'integer', minimum: 0 } },
      required: ['count'],
    },
    annotations: {
      effectHint: 'none',
      outputTrustHint: 'trusted',
      audienceHint: 'user',
    },
  },
  execute: () => ({ count: 2 }),
})

const result = await webmcp.callTool('get-count')
// result.value → { count: 2 }
```

`listTools()` returns detached, flat metadata for both forms. It preserves supplied hints, including the legacy booleans `readOnlyHint`, `untrustedContentHint` and `consequentialHint`. Hints are descriptive. Invalid values reject registration with `INVALID_TOOL`.

| Hint              | Values                                         |
| ----------------- | ---------------------------------------------- |
| `effectHint`      | `unknown`, `none`, `modifies`, `consequential` |
| `outputTrustHint` | `unknown`, `trusted`, `untrusted`              |
| `audienceHint`    | `unknown`, `user`, `developer`                 |

By default, a declared `outputSchema` validates the parsed `result.value`, including scalar results. Returning `{ count: -1 }` above rejects the call with `INVALID_OUTPUT` and an issue at `/count` with keyword `minimum`. The callback has already run and its side effects remain. Without an output schema, only JSON serialization applies.

Set `validateOutput: false` in `createWebMcpTestkit` or any runner setup to skip result checks. Registration still compiles both supplied schemas and rejects invalid ones with `INVALID_SCHEMA`. Input validation and JSON serialization still run.
