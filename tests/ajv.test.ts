import { test } from 'webmcp-testkit/vitest'

test.for([
  { type: 'imaginary' },
  { $async: true, type: 'object' },
  { $ref: 'https://example.com/schema.json' },
  {
    type: 'object',
    properties: { email: { type: 'string', format: 'unknown-format' } },
  },
  { $schema: 'http://json-schema.org/draft-07/schema#', type: 'object' },
])(
  'unsupported schemas fail atomically: %j',
  async (inputSchema, { webmcp, expect }) => {
    await expect(
      webmcp.registrar.registerTool({
        name: 'invalid',
        description: 'Invalid schema',
        inputSchema,
        execute: () => null,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEMA' })
    expect(webmcp.listTools()).toEqual([])
  },
)

test('reports structured validation issues without coercion', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool({
    name: 'count',
    description: 'Count an integer',
    inputSchema: { type: 'object', properties: { count: { type: 'integer' } } },
    execute: input => input,
  })
  await expect(webmcp.callTool('count', { count: '2' })).rejects.toMatchObject({
    code: 'INVALID_INPUT',
    issues: [{ path: '/count', keyword: 'type', message: 'must be integer' }],
  })
})

test('resolves local references and isolates identical schema IDs', async ({
  webmcp,
  expect,
}) => {
  await Promise.all(
    ['first', 'second'].map(name =>
      webmcp.registrar.registerTool({
        name,
        description: 'Resolve a local schema',
        inputSchema: {
          $id: 'https://example.com/tool',
          type: 'object',
          $defs: { quantity: { type: 'integer', minimum: 1 } },
          properties: { count: { $ref: '#/$defs/quantity' } },
        },
        execute: input => input,
      }),
    ),
  )
  expect(webmcp.listTools().map(tool => tool.name)).toEqual(['first', 'second'])
  await expect(webmcp.callTool('first', { count: 0 })).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  })
  expect(await webmcp.callTool('second', { count: 1 })).toEqual({
    serialized: '{"count":1}',
    value: { count: 1 },
  })
})

test('does not apply schema defaults', async ({ webmcp, expect }) => {
  await webmcp.registrar.registerTool({
    name: 'default',
    description: 'Preserve missing properties',
    inputSchema: {
      type: 'object',
      properties: { count: { type: 'integer', default: 1 } },
    },
    execute: input => input,
  })
  expect(await webmcp.callTool('default')).toEqual({
    serialized: '{}',
    value: {},
  })
})
