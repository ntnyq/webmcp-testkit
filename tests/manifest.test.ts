import { expect, test } from 'vitest'
import { diffToolManifests } from 'webmcp-testkit'
import type { ToolManifest, ToolMetadata } from 'webmcp-testkit'
import { test as fixture } from 'webmcp-testkit/vitest'

const tool = { name: 'lookup', description: 'Look up a record' }

function snapshot(fields: Partial<ToolMetadata> = {}): ToolManifest {
  return {
    version: 1,
    tools: [{ ...tool, ...fields }],
  }
}

const execute = () => true
const schema = (values: string[]) => ({
  properties: {
    'a/b~': { items: { properties: { constructor: { enum: values } } } },
  },
})

fixture(
  'exports sorted detached JSON without callbacks or history',
  async ({ webmcp, expect: check }) => {
    const baseline = webmcp.exportManifest()

    await webmcp.registrar.registerTool({ ...tool, execute })
    const lifetime = new AbortController()

    await webmcp.toolManager.registerTool(
      {
        name: 'a',
        naturalLanguageProperties: {
          description: 'First',
          title: 'A',
          annotations: { readOnlyHint: true },
          inputSchema: { type: 'object', properties: { z: {}, a: {} } },
          outputSchema: { type: 'boolean' },
        },
        execute,
      },
      { signal: lifetime.signal },
    )
    const manifest = webmcp.exportManifest()

    check(baseline).toStrictEqual({ version: 1, tools: [] })
    check(manifest.tools).toStrictEqual(webmcp.listTools())
    check(JSON.stringify(manifest)).toContain('"properties":{"a":{},"z":{}}')
    await webmcp.callTool('a')
    check(webmcp.exportManifest()).toStrictEqual(
      JSON.parse(JSON.stringify(manifest)),
    )
    const first = manifest.tools[0]

    if (first?.inputSchema && first.annotations) {
      first.inputSchema['type'] = 'string'
      first.annotations.readOnlyHint = false
    }

    check(webmcp.listTools()[0]).toMatchObject({
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    })
    lifetime.abort()
    check(webmcp.exportManifest()).toStrictEqual(snapshot())
    check(manifest.tools).toHaveLength(2)
  },
)

test('represents renames as removal and addition and isolates diagnostics', () => {
  const before = snapshot()
  const diff = diffToolManifests(before, snapshot({ name: 'find' }))

  expect(diff.breaking).toStrictEqual([
    {
      tool: 'lookup',
      kind: 'removed',
      path: '',
      before: tool,
      after: undefined,
    },
  ])
  expect(diff.nonBreaking).toStrictEqual([
    {
      tool: 'find',
      kind: 'added',
      path: '',
      before: undefined,
      after: { ...tool, name: 'find' },
    },
  ])
  expect(diff.breaking[0]?.before).not.toBe(before.tools[0])
})

test('ignores tool, key and set ordering while preserving literal array order', () => {
  const a = snapshot({
    inputSchema: {
      required: ['a', 'b'],
      type: ['string', 'number'],
      enum: [{ a: 1, b: 2 }, [1, 2]],
    },
  })
  const b = snapshot({
    inputSchema: {
      enum: [[1, 2], { b: 2, a: 1 }],
      type: ['number', 'string'],
      required: ['b', 'a'],
    },
  })
  const other = { ...tool, name: 'other' }

  expect(
    diffToolManifests(
      { ...a, tools: [other, ...a.tools] },
      { ...b, tools: [...b.tools, other] },
    ),
  ).toStrictEqual({ breaking: [], warnings: [], nonBreaking: [] })
  expect(
    diffToolManifests(
      snapshot({ inputSchema: { const: [1, 2] } }),
      snapshot({ inputSchema: { const: [2, 1] } }),
    ).breaking,
  ).toHaveLength(1)
})

test('reports escaped pointers and separates metadata, annotations and complex schemas', () => {
  const before = snapshot({ inputSchema: schema(['x', 'y']) })
  const after = snapshot({
    description: 'Updated',
    title: 'Lookup',
    annotations: { effectHint: 'modifies' },
    inputSchema: { ...schema(['y']), anyOf: [{}] },
  })
  const changes = diffToolManifests(before, after)

  expect(changes.breaking).toStrictEqual([
    {
      tool: 'lookup',
      kind: 'changed',
      path: '/inputSchema/properties/a~1b~0/items/properties/constructor/enum',
      before: ['x', 'y'],
      after: ['y'],
    },
  ])
  expect(changes.warnings.map(change => change.path)).toStrictEqual([
    '/annotations',
    '/inputSchema/anyOf',
  ])
  expect(changes.nonBreaking.map(change => change.path)).toStrictEqual([
    '/description',
    '/title',
  ])
})

test.each([
  [{}, { required: ['id'] }],
  [{ type: 'number' }, { type: 'integer' }],
  [{ type: ['string', 'null'] }, { type: 'string' }],
  [{ enum: [1, 2] }, { enum: [2] }],
  [{ minimum: 1 }, { minimum: 2 }],
  [{ maxLength: 10 }, { maxLength: 8 }],
  [{}, { additionalProperties: false }],
  [{}, { const: 0 }],
  [{ items: true }, { items: false }],
])('reverses compatibility for output guarantees %j to %j', (wide, narrow) => {
  const a = snapshot({ inputSchema: wide, outputSchema: wide })
  const b = snapshot({ inputSchema: narrow, outputSchema: narrow })
  const forward = diffToolManifests(a, b)
  const reverse = diffToolManifests(b, a)

  expect(forward.breaking.map(change => change.path)).toStrictEqual([
    expect.stringMatching(/^\/inputSchema\//u),
  ])
  expect(reverse.breaking.map(change => change.path)).toStrictEqual([
    expect.stringMatching(/^\/outputSchema\//u),
  ])
  expect(forward.nonBreaking).toHaveLength(1)
  expect(reverse.nonBreaking).toHaveLength(1)
})

test('detects removal of required output fields and addition of optional inputs', () => {
  const before = snapshot({
    outputSchema: { properties: { id: {} }, required: ['id'] },
  })
  const after = snapshot({
    inputSchema: { type: 'object', properties: { limit: { type: 'integer' } } },
    outputSchema: {},
  })
  const diff = diffToolManifests(before, after)

  expect(diff.breaking.map(change => change.path)).toStrictEqual([
    '/outputSchema/properties/id',
    '/outputSchema/required',
  ])
  expect(diff.nonBreaking.map(change => change.path)).toStrictEqual([
    '/inputSchema/properties/limit',
  ])
  expect(diffToolManifests(before, snapshot()).breaking[0]?.path).toBe(
    '/outputSchema',
  )
})

test('rejects duplicate names and unsupported versions in saved baselines', () => {
  expect(() =>
    diffToolManifests({ version: 1, tools: [tool, tool] }, snapshot()),
  ).toThrow(TypeError)
  const invalid = snapshot()

  Object.assign(invalid, { version: 2 })
  expect(() => diffToolManifests(invalid, snapshot())).toThrow(TypeError)
})

test('flags new output keys when consumers reject additional properties', () => {
  const before = snapshot({ outputSchema: { additionalProperties: false } })
  const after = snapshot({
    outputSchema: {
      additionalProperties: false,
      properties: { id: { type: 'number' } },
    },
  })

  expect(diffToolManifests(before, after).breaking[0]?.path).toBe(
    '/outputSchema/properties/id',
  )
})

test('compares new fields against their previous additional property schema', () => {
  const outputSchema = {
    type: 'object',
    additionalProperties: { type: 'string' },
  }
  const before = snapshot({ outputSchema })
  const compare = (id: Record<string, unknown>) =>
    diffToolManifests(
      before,
      snapshot({
        outputSchema: { ...outputSchema, properties: { id } },
      }),
    )

  expect(compare({ type: 'number' }).breaking).toMatchObject([
    { path: '/outputSchema/properties/id' },
  ])
  expect(compare({ type: 'string' }).nonBreaking).toHaveLength(1)
  expect(compare({ type: 'string', pattern: '^a' }).warnings).toHaveLength(1)
  expect(
    diffToolManifests(
      snapshot({ inputSchema: outputSchema }),
      snapshot({
        inputSchema: {
          ...outputSchema,
          properties: { id: { type: 'string', minLength: 2 } },
        },
      }),
    ).breaking,
  ).toHaveLength(1)
})
