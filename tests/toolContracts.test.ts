import { vi } from 'vitest'
import { createWebMcpTestkit } from 'webmcp-testkit'
import type { NaturalLanguageProperties, ToolManagerTool } from 'webmcp-testkit'
import { createWebMcpTest, test } from 'webmcp-testkit/vitest'

const flat = {
  name: 'count',
  description: 'Read the count',
  execute: () => 1,
}

function defineTool(): ToolManagerTool & {
  naturalLanguageProperties: NaturalLanguageProperties
} {
  return {
    name: flat.name,
    naturalLanguageProperties: {
      title: 'Count',
      description: flat.description,
      inputSchema: { type: 'object', additionalProperties: false },
      outputSchema: { type: 'integer' },
      annotations: {
        effectHint: 'none',
        outputTrustHint: 'trusted',
        audienceHint: 'user',
      },
    },
    execute: flat.execute,
  }
}

test('nested and flat definitions share registrations and return detached flat metadata', async ({
  webmcp,
  expect,
}) => {
  const tool = defineTool()
  const lifetime = new AbortController()

  await webmcp.registrar.registerTool(tool, { signal: lifetime.signal })
  await expect(webmcp.registrar.registerTool(flat)).rejects.toMatchObject({
    code: 'DUPLICATE_TOOL',
  })
  const properties = tool.naturalLanguageProperties

  properties.outputSchema['type'] = 'string'

  if (properties.annotations) {
    properties.annotations.effectHint = 'modifies'
  }

  const [metadata] = webmcp.listTools()

  if (metadata?.outputSchema) {
    metadata.outputSchema['type'] = 'boolean'
  }

  expect(webmcp.listTools()).toEqual([
    { name: flat.name, ...defineTool().naturalLanguageProperties },
  ])
  await expect(webmcp.callTool('count', { extra: true })).rejects.toMatchObject(
    { code: 'INVALID_INPUT' },
  )
  const pending = webmcp.callTool('count')

  lifetime.abort()
  await webmcp.registrar.registerTool({
    ...flat,
    outputSchema: { type: 'string' },
  })
  await expect(pending).resolves.toEqual({ serialized: '1', value: 1 })
  await expect(webmcp.callTool('count')).rejects.toMatchObject({
    code: 'INVALID_OUTPUT',
  })
})

test('validates the JSON result once and records output issues', async ({
  webmcp,
  expect,
}) => {
  const toJSON = vi.fn<() => { count: string }>(() => ({
    count: '1',
  }))

  await webmcp.registrar.registerTool({
    ...flat,
    annotations: {
      readOnlyHint: true,
      effectHint: 'unknown',
      outputTrustHint: 'untrusted',
      audienceHint: 'developer',
    },
    outputSchema: {
      type: 'object',
      properties: { count: { type: 'integer' } },
    },
    execute() {
      return {
        count: 1,
        toJSON,
      }
    },
  })
  await expect(webmcp.callTool('count')).rejects.toMatchObject({
    code: 'INVALID_OUTPUT',
    issues: [{ path: '/count', keyword: 'type', message: 'must be integer' }],
  })
  expect(toJSON).toHaveBeenCalledTimes(1)
  expect(webmcp.getCalls()).toEqual([
    { id: 1, toolName: 'count', status: 'failed', errorCode: 'INVALID_OUTPUT' },
  ])
  webmcp.assertIdle()
})

test.for([
  { effectHint: true },
  { effectHint: 'trusted' },
  { outputTrustHint: 'user' },
  { audienceHint: 'none' },
])('rejects invalid hints %j', async (annotations, { webmcp, expect }) => {
  await expect(
    webmcp.registrar.registerTool({
      ...flat,
      // @ts-expect-error Invalid enum values from JavaScript callers.
      annotations,
    }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  expect(webmcp.listTools()).toEqual([])
})

test.for(['inputSchema', 'outputSchema'] as const)(
  'requires nested %s',
  async (key, { webmcp, expect }) => {
    const tool = defineTool()

    Reflect.deleteProperty(tool.naturalLanguageProperties, key)
    await expect(webmcp.registrar.registerTool(tool)).rejects.toMatchObject({
      code: 'INVALID_SCHEMA',
    })
    expect(webmcp.listTools()).toEqual([])
  },
)

test('serialization failures precede output checks', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool({
    ...flat,
    outputSchema: { type: 'number' },
    execute: () => 1n,
  })
  await expect(webmcp.callTool('count')).rejects.toMatchObject({
    code: 'SERIALIZATION_ERROR',
  })
})

const relaxed = createWebMcpTest({ validateOutput: false })

relaxed(
  'disabling result checks keeps schema compilation and input validation',
  async ({ webmcp, expect }) => {
    await expect(
      webmcp.registrar.registerTool({
        ...flat,
        outputSchema: { type: 'invalid' },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_SCHEMA' })
    const tool = defineTool()

    tool.execute = () => '1'
    await webmcp.registrar.registerTool(tool)
    await expect(
      webmcp.callTool('count', { extra: true }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(webmcp.callTool('count')).resolves.toEqual({
      serialized: '"1"',
      value: '1',
    })
  },
)

test('rejects non-boolean output validation options', ({ expect }) => {
  expect(() =>
    createWebMcpTestkit({
      validator: { compile: () => () => [] },
      // @ts-expect-error JavaScript callers may pass a string.
      validateOutput: 'false',
    }),
  ).toThrow(expect.objectContaining({ code: 'INVALID_OPTIONS' }))
})

test('cancellation during output validation takes precedence over issues', async ({
  expect,
}) => {
  const controller = new AbortController()
  const kit = createWebMcpTestkit({
    validator: {
      compile(schema) {
        if (schema['type'] === 'object') {
          return () => []
        }

        return () => {
          controller.abort()

          return [{ path: '', keyword: 'type', message: 'Expected string' }]
        }
      },
    },
  })

  try {
    await kit.registrar.registerTool({
      ...flat,
      outputSchema: { type: 'string' },
    })
    await expect(
      kit.callTool('count', {}, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' })
    expect(kit.getCalls()[0]?.errorCode).toBe('ABORTED')
    kit.assertIdle()
  } finally {
    kit.dispose()
  }
})
