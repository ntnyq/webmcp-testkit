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
    const remove = vi.spyOn(AbortSignal.prototype, 'removeEventListener')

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

test('callbacks never receive the internal registration as this', async ({
  expect,
}) => {
  const validate = vi.fn<() => []>(() => [])
  const execute = vi.fn<() => null>(() => null)
  const kit = createWebMcpTestkit({ validator: { compile: () => validate } })

  try {
    await kit.registrar.registerTool(createTool(execute))
    await kit.callTool('echo')
    expect(validate.mock.contexts).toEqual([undefined])
    expect(execute.mock.contexts).toEqual([undefined])
  } finally {
    kit.dispose()
  }
})

test.for([
  ['boolean', (): boolean => false],
  [
    'object',
    () => ({
      length: 0,
    }),
  ],
  ['promise', () => Promise.resolve([])],
  ['rejected promise', () => Promise.reject(new Error('validation failed'))],
] as const)(
  'rejects a validator returning a %s',
  async ([, validate], { expect }) => {
    const execute = vi.fn<() => null>(() => null)
    const kit = createWebMcpTestkit({
      // @ts-expect-error JavaScript validators may violate the synchronous contract.
      validator: { compile: () => validate },
    })

    try {
      await kit.registrar.registerTool(createTool(execute))
      await expect(kit.callTool('echo')).rejects.toMatchObject({
        code: 'EXECUTION_FAILED',
        cause: { name: 'TypeError' },
      })
      expect(execute).not.toHaveBeenCalled()
      kit.assertIdle()
    } finally {
      kit.dispose()
    }
  },
)

test('registration validates the same snapshot it publishes', async ({
  webmcp,
  expect,
}) => {
  const name = vi
    .fn<() => string>(() => 'invalid name')
    .mockReturnValueOnce('echo')
  const hint = vi.fn<() => boolean>(() => false).mockReturnValueOnce(true)
  const schema = vi.fn<() => { type: string }>(() => ({
    type: 'object',
  }))

  await webmcp.registrar.registerTool({
    ...createTool(),
    get name() {
      return name()
    },
    get inputSchema() {
      return schema()
    },
    annotations: {
      get readOnlyHint() {
        return hint()
      },
    },
  })
  expect(webmcp.listTools()).toMatchObject([
    {
      name: 'echo',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object' },
    },
  ])

  for (const read of [name, hint, schema]) {
    expect(read).toHaveBeenCalledTimes(1)
  }
})

test('invalid signals cannot leak calls or registrations', async ({
  webmcp,
  expect,
}) => {
  const options = { signal: new AbortController() }

  await expect(
    // @ts-expect-error A controller is not a signal.
    webmcp.registrar.registerTool(createTool(), options),
  ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  expect(webmcp.listTools()).toEqual([])
  await webmcp.registrar.registerTool(createTool())
  // @ts-expect-error A controller is not a signal.
  await expect(webmcp.callTool('echo', {}, options)).rejects.toMatchObject({
    code: 'INVALID_OPTIONS',
  })
  expect(webmcp.getCalls()).toMatchObject([
    { status: 'failed', errorCode: 'INVALID_OPTIONS' },
  ])
  webmcp.assertIdle()
})

test('unreadable call options leave a failed record', async ({
  webmcp,
  expect,
}) => {
  const cause = new Error('cannot read timeout')

  await expect(
    webmcp.callTool(
      'echo',
      {},
      {
        get timeoutMs(): number {
          throw cause
        },
      },
    ),
  ).rejects.toMatchObject({ code: 'INVALID_OPTIONS', cause })
  expect(webmcp.getCalls()).toMatchObject([
    { status: 'failed', errorCode: 'INVALID_OPTIONS' },
  ])
  webmcp.assertIdle()
})

test('cleanup failures release pending calls and preserve the original error', async ({
  webmcp,
  expect,
}) => {
  const { signal } = new AbortController()
  const cleanupError = new Error('cleanup failed')
  const remove = vi
    .spyOn(AbortSignal.prototype, 'removeEventListener')
    .mockImplementation(() => {
      throw cleanupError
    })

  try {
    await webmcp.registrar.registerTool(createTool())
    await expect(
      webmcp.callTool('echo', null, { signal }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(webmcp.callTool('echo', {}, { signal })).rejects.toMatchObject(
      { code: 'EXECUTION_FAILED', cause: cleanupError },
    )
    webmcp.assertIdle()
  } finally {
    remove.mockRestore()
  }
})

test('rejects asynchronous compilers without leaving an unhandled rejection', async ({
  expect,
}) => {
  const kit = createWebMcpTestkit({
    // @ts-expect-error JavaScript compilers can accidentally return promises.
    validator: { compile: () => Promise.reject(new Error('compiler failed')) },
  })

  try {
    await expect(
      kit.registrar.registerTool(createTool()),
    ).rejects.toMatchObject({
      code: 'INVALID_SCHEMA',
    })
    expect(kit.listTools()).toEqual([])
  } finally {
    kit.dispose()
  }
})

test('disposes every registration and pending call when listener removal throws', async ({
  webmcp,
  expect,
}) => {
  const controller = new AbortController()

  await webmcp.registrar.registerTool(
    createTool(() => new Promise(() => {})),
    { signal: controller.signal },
  )
  await webmcp.registrar.registerTool({ ...createTool(), name: 'other' })
  const pending = expect(webmcp.callTool('echo')).rejects.toMatchObject({
    code: 'DISPOSED',
  })
  const remove = vi
    .spyOn(AbortSignal.prototype, 'removeEventListener')
    .mockImplementationOnce(() => {
      throw new Error('cleanup failed')
    })

  try {
    webmcp.dispose()
    expect(remove).toHaveBeenCalled()
    expect(webmcp.listTools()).toEqual([])
    await pending
    webmcp.assertIdle()
  } finally {
    remove.mockRestore()
  }
})

test('isolates registration, calls, waits and discovery from stopped abort events', async ({
  webmcp,
  expect,
}) => {
  const controller = new AbortController()
  const { signal } = controller

  signal.addEventListener('abort', event => event.stopImmediatePropagation())
  await webmcp.registrar.registerTool(
    createTool(() => new Promise(() => {})),
    { signal },
  )
  const source = webmcp.createToolSource({ signal })

  await Promise.resolve()
  expect(source.tools).toHaveLength(1)
  const call = webmcp.callTool('echo', {}, { signal })
  const wait = webmcp.waitForTool('other', { signal })

  await Promise.resolve()
  controller.abort('cancelled')
  expect(webmcp.listTools()).toEqual([])
  expect(source.tools).toEqual([])

  for (const result of [call, wait]) {
    await expect(result).rejects.toMatchObject({
      code: 'ABORTED',
      cause: 'cancelled',
    })
  }

  await expect(webmcp.callTool('echo')).rejects.toMatchObject({
    code: 'TOOL_NOT_FOUND',
  })
})
