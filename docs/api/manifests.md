# Tool contract snapshots and compatibility

Call `webmcp.exportManifest()` after registration. For asynchronous setup, await `webmcp.waitForToolsReady()` first. The returned `ToolManifest` contains `{ version: 1, tools }`. Each call copies the flat metadata, sorts tools by name and object keys recursively, and preserves array order. Callbacks, call history and runtime state stay out of the snapshot.

```ts
import { diffToolManifests } from 'webmcp-testkit'
import { test } from 'webmcp-testkit/vitest'

test('preserves the lookup contract', async ({ webmcp, expect }) => {
  const tool = { name: 'lookup', description: 'Find a record' }
  const previous = {
    version: 1,
    tools: [{ ...tool, inputSchema: { type: 'object' } }],
  } as const

  await webmcp.registrar.registerTool({
    ...tool,
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer' } },
    },
    execute: () => [],
  })

  const current = webmcp.exportManifest()
  const changes = diffToolManifests(previous, current)
  expect(changes.breaking).toEqual([])
  expect(changes.nonBreaking[0]?.path).toBe('/inputSchema/properties/limit')
  expect(current).toMatchSnapshot()
})
```

For CI, save `JSON.stringify(current, null, 2)` as a reviewed baseline and pass the parsed baseline first. Update it after reviewing the changes. The core reads and writes no files. Duplicate names and unsupported manifest versions throw `TypeError`.

`diffToolManifests(previous, current)` returns a `ToolManifestDiff` with three arrays. Each `ToolManifestChange` includes `tool`, `kind` (`added`, `removed`, `changed`), `before`, `after` and a JSON Pointer `path` relative to the tool. The empty path refers to the whole tool. Missing values are `undefined`.

| Group         | Examples                                                                                                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `breaking`    | Removed tool or declared property, new required input, narrower input enum, removed output schema or required output guarantee, wider output type, new output field when the previous schema forbids extra keys |
| `nonBreaking` | New tool, optional input field, title or description edit, wider input type, narrower output enum                                                                                                               |
| `warnings`    | Changed annotations or constraints requiring review, including `$ref`, `anyOf` and `pattern`                                                                                                                    |

Names are case-sensitive. A rename produces a removal and an addition. The comparison follows nested `properties`, `items` and `additionalProperties`, checks common numeric and size bounds, and ignores order in `required`, `enum` and type unions. Rules apply per keyword. Review interactions between constraints manually. For example, adding `limit` to `required` in the example produces a breaking change at `/inputSchema/required`.
