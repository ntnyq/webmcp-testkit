import { vi } from 'vitest'
import { createWebMcpTestkit, WebMcpTestkitError } from 'webmcp-testkit'
import type { ToolDefinition } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'
import { test } from 'webmcp-testkit/vitest'

function createTool(
  execute: ToolDefinition['execute'] = input => input,
): ToolDefinition {
  return {
    name: 'echo',
    description: 'Echo JSON input',
    execute,
  }
}

test.for([null, [], 'text', 1, true])(
  'rejects non-object input: %j',
  async (input, { webmcp, expect }) => {
    const execute = vi.fn<ToolDefinition['execute']>()

    await webmcp.registrar.registerTool(createTool(execute))
    await expect(webmcp.callTool('echo', input)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    expect(execute).not.toHaveBeenCalled()
  },
)

test('cyclic inputs and outputs fail at their JSON boundary', async ({
  webmcp,
  expect,
}) => {
  const cycle: Record<string, unknown> = {}

  cycle['self'] = cycle
  const execute = vi.fn<ToolDefinition['execute']>(() => cycle)

  await webmcp.registrar.registerTool(createTool(execute))
  await expect(webmcp.callTool('echo', cycle)).rejects.toMatchObject({
    code: 'SERIALIZATION_ERROR',
  })
  expect(execute).not.toHaveBeenCalled()
  await expect(webmcp.callTool('echo')).rejects.toMatchObject({
    code: 'SERIALIZATION_ERROR',
  })
  webmcp.assertIdle()
})

test('input is captured when the call starts and output is detached', async ({
  webmcp,
  expect,
}) => {
  const output = { nested: { count: 2 } }
  const execute = vi.fn<ToolDefinition['execute']>(() => output)

  await webmcp.registrar.registerTool(createTool(execute))
  const input = { nested: { count: 1 } }
  const pending = webmcp.callTool('echo', input)

  input.nested.count = 99
  const result = await pending

  output.nested.count = 99
  expect(execute.mock.calls[0]?.[0]).toEqual({ nested: { count: 1 } })
  expect(result.value).toEqual({ nested: { count: 2 } })
})

test('metadata, nested schemas, callbacks and history are captured independently', async ({
  webmcp,
  expect,
}) => {
  const schema = { type: 'object', properties: { count: { type: 'integer' } } }
  const tool = {
    ...createTool(() => 'original'),
    inputSchema: schema,
    annotations: { readOnlyHint: true },
  }

  await webmcp.registrar.registerTool(tool)
  schema.properties.count.type = 'string'
  tool.annotations.readOnlyHint = false
  tool.execute = () => 'replacement'
  const [metadata] = webmcp.listTools()

  expect(metadata?.annotations).toEqual({ readOnlyHint: true })

  if (metadata?.inputSchema) {
    metadata.inputSchema['properties'] = {}
  }

  expect(await webmcp.callTool('echo', { count: 1 })).toEqual({
    serialized: '"original"',
    value: 'original',
  })
  const [record] = webmcp.getCalls()

  if (record) {
    record.status = 'failed'
  }

  expect(webmcp.getCalls()[0]?.status).toBe('succeeded')
  await expect(webmcp.callTool('echo', { count: '1' })).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  })
})

test.for([0, -1, 0.5, Number.NaN, Infinity, 2_147_483_648])(
  'rejects invalid default timeout: %s',
  (timeoutMs, { expect }) => {
    expect(() =>
      createWebMcpTestkit({ validator: createAjvValidator(), timeoutMs }),
    ).toThrow(WebMcpTestkitError)
  },
)

test('requires an explicit core validator', ({ expect }) => {
  // @ts-expect-error Core callers cannot accidentally omit schema validation.
  expect(() => createWebMcpTestkit({})).toThrow(/SchemaValidator/u)
})

test.for(['', ' ', 'invalid name', 'a'.repeat(129)])(
  'rejects invalid names: %s',
  async (name, { webmcp, expect }) => {
    await expect(
      webmcp.registrar.registerTool({ ...createTool(), name }),
    ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  },
)

test('rejects malformed optional metadata at runtime', async ({
  webmcp,
  expect,
}) => {
  await expect(
    webmcp.registrar.registerTool({ ...createTool(), description: ' ' }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  await expect(
    webmcp.registrar.registerTool({
      ...createTool(),
      // @ts-expect-error Validate metadata supplied by JavaScript callers too.
      title: 1,
    }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  await expect(
    webmcp.registrar.registerTool({
      ...createTool(),
      // @ts-expect-error Annotation hints are booleans.
      annotations: { readOnlyHint: 'yes' },
    }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  expect(webmcp.listTools()).toEqual([])
})

test('registration abort and dispose during compilation prevent a commit', async ({
  expect,
}) => {
  const controller = new AbortController()
  const webmcp = createWebMcpTestkit({
    validator: {
      compile() {
        controller.abort()

        return () => []
      },
    },
  })

  try {
    await expect(
      webmcp.registrar.registerTool(createTool(), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'ABORTED' })
    expect(webmcp.listTools()).toEqual([])
  } finally {
    webmcp.dispose()
  }

  const disposed = createWebMcpTestkit({
    validator: {
      compile() {
        disposed.dispose()

        return () => []
      },
    },
  })

  await expect(
    disposed.registrar.registerTool(createTool()),
  ).rejects.toMatchObject({ code: 'DISPOSED' })
  expect(disposed.listTools()).toEqual([])
})

test('dispose during input serialization prevents execution', async ({
  webmcp,
  expect,
}) => {
  const execute = vi.fn<ToolDefinition['execute']>(() => 'unexpected')

  await webmcp.registrar.registerTool(createTool(execute))
  await expect(
    webmcp.callTool('echo', {
      toJSON() {
        webmcp.dispose()

        return {}
      },
    }),
  ).rejects.toMatchObject({ code: 'DISPOSED' })
  expect(execute).not.toHaveBeenCalled()
  webmcp.assertIdle()
})

test('abort during output serialization cannot report success', async ({
  webmcp,
  expect,
}) => {
  const controller = new AbortController()

  await webmcp.registrar.registerTool(
    createTool(() => ({
      toJSON() {
        controller.abort('serialize cancellation')

        return {
          ok: true,
        }
      },
    })),
  )
  await expect(
    webmcp.callTool('echo', {}, { signal: controller.signal }),
  ).rejects.toMatchObject({ code: 'ABORTED', cause: 'serialize cancellation' })
  expect(webmcp.getCalls()[0]?.status).toBe('failed')
})

test('cancellation wins over callback rejection and skips late serialization', async ({
  webmcp,
  expect,
}) => {
  const output = Promise.withResolvers<unknown>()
  const controller = new AbortController()
  const toJSON = vi.fn<() => object>(() => ({}))

  await webmcp.registrar.registerTool(createTool(() => output.promise))
  const pending = webmcp.callTool('echo', {}, { signal: controller.signal })
  const assertion = expect(pending).rejects.toMatchObject({ code: 'ABORTED' })

  await Promise.resolve()
  controller.abort()
  await assertion
  output.resolve({ toJSON })
  await Promise.resolve()
  await Promise.resolve()
  expect(toJSON).not.toHaveBeenCalled()
  expect(webmcp.getCalls()[0]?.errorCode).toBe('ABORTED')
})

test('one cancelled call does not affect another call of the same tool', async ({
  webmcp,
  expect,
}) => {
  const output = Promise.withResolvers<string>()
  const controller = new AbortController()

  await webmcp.registrar.registerTool(createTool(() => output.promise))
  const first = webmcp.callTool('echo', {}, { signal: controller.signal })
  const second = webmcp.callTool('echo')
  const assertion = expect(first).rejects.toMatchObject({ code: 'ABORTED' })

  controller.abort()
  await assertion
  output.resolve('done')
  expect(await second).toEqual({ serialized: '"done"', value: 'done' })
  expect(webmcp.getCalls().map(record => record.status)).toEqual([
    'failed',
    'succeeded',
  ])
})

test('success removes cancellation listeners and timers', async ({
  webmcp,
  expect,
}) => {
  vi.useFakeTimers()

  try {
    const controller = new AbortController()
    const remove = vi.spyOn(controller.signal, 'removeEventListener')

    await webmcp.registrar.registerTool(createTool())
    await webmcp.callTool('echo', {}, { signal: controller.signal })
    expect(vi.getTimerCount()).toBe(0)
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
    controller.abort()
    expect(webmcp.getCalls()[0]?.status).toBe('succeeded')
  } finally {
    vi.useRealTimers()
    vi.restoreAllMocks()
  }
})

test('dispose closes calls and retains diagnostic history', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(createTool())
  await webmcp.callTool('echo')
  webmcp.dispose()
  await expect(webmcp.callTool('echo')).rejects.toMatchObject({
    code: 'DISPOSED',
  })
  expect(webmcp.getCalls()).toEqual([
    { id: 1, toolName: 'echo', status: 'succeeded' },
  ])
})
