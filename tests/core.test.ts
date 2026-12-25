import { vi } from 'vitest'
import type { ToolDefinition } from 'webmcp-testkit'
import { test } from 'webmcp-testkit/vitest'

function defineEchoTool(
  execute: ToolDefinition['execute'] = input => input,
): ToolDefinition {
  return {
    name: 'echo',
    description: 'Echo a positive integer',
    inputSchema: {
      type: 'object',
      properties: { count: { type: 'integer', minimum: 1 } },
      required: ['count'],
      additionalProperties: false,
    },
    execute,
  }
}

function createDeferred<Value>() {
  return Promise.withResolvers<Value>()
}

test('duplicate registration preserves the existing callback', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(defineEchoTool(() => 'original'))
  await expect(
    webmcp.registrar.registerTool(defineEchoTool(() => 'replacement')),
  ).rejects.toMatchObject({ code: 'DUPLICATE_TOOL' })
  expect((await webmcp.callTool('echo', { count: 1 })).value).toBe('original')
})

test('invalid schema never creates a partial registration', async ({
  webmcp,
  expect,
}) => {
  await expect(
    webmcp.registrar.registerTool({
      ...defineEchoTool(),
      inputSchema: { type: 'imaginary' },
    }),
  ).rejects.toMatchObject({ code: 'INVALID_SCHEMA' })
  expect(webmcp.listTools()).toEqual([])
})

test('invalid names are rejected', async ({ webmcp, expect }) => {
  await expect(
    webmcp.registrar.registerTool({
      ...defineEchoTool(),
      name: 'invalid name',
    }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
})

test('missing tools fail without fabricating a result', async ({
  webmcp,
  expect,
}) => {
  await expect(webmcp.callTool('missing')).rejects.toMatchObject({
    code: 'TOOL_NOT_FOUND',
  })
  expect(webmcp.getCalls()).toEqual([
    {
      id: 1,
      toolName: 'missing',
      status: 'failed',
      errorCode: 'TOOL_NOT_FOUND',
    },
  ])
})

test.for([{ count: '1' }, { count: 0 }, { count: 1, extra: true }, {}])(
  'invalid input never invokes the callback: %j',
  async (input, { webmcp, expect }) => {
    const execute = vi.fn<ToolDefinition['execute']>(() => 'should not run')

    await webmcp.registrar.registerTool(defineEchoTool(execute))
    await expect(webmcp.callTool('echo', input)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    expect(execute).not.toHaveBeenCalled()
  },
)

test('registration metadata and discovery results are defensive copies', async ({
  webmcp,
  expect,
}) => {
  const tool = defineEchoTool()

  await webmcp.registrar.registerTool(tool)
  tool.description = 'mutated'
  tool.inputSchema = { type: 'string' }
  const [first] = webmcp.listTools()

  if (!first) {
    throw new Error('Missing registration')
  }

  first.description = 'also mutated'
  expect(webmcp.listTools()[0]?.description).toBe('Echo a positive integer')
  expect((await webmcp.callTool('echo', { count: 1 })).value).toEqual({
    count: 1,
  })
})

test('handler mutation cannot affect input supplied by the caller', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(
    defineEchoTool(input => {
      Object.assign(input, { count: 7 })

      return input
    }),
  )
  const input = { count: 1 }

  expect((await webmcp.callTool('echo', input)).value).toEqual({ count: 7 })
  expect(input).toEqual({ count: 1 })
})

test('strings are JSON encoded and decoded exactly once', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(defineEchoTool(() => '{"count":1}'))
  expect(await webmcp.callTool('echo', { count: 1 })).toEqual({
    serialized: '"{\\"count\\":1}"',
    value: '{"count":1}',
  })
})

test('callback failures preserve their original cause', async ({
  webmcp,
  expect,
}) => {
  const cause = new Error('Database unavailable')

  await webmcp.registrar.registerTool(
    defineEchoTool(() => {
      throw cause
    }),
  )
  await expect(webmcp.callTool('echo', { count: 1 })).rejects.toMatchObject({
    code: 'EXECUTION_FAILED',
    cause,
  })
})

test.for([undefined, 1n])(
  'nonserializable results reject: %s',
  async (output, { webmcp, expect }) => {
    await webmcp.registrar.registerTool(defineEchoTool(() => output))
    await expect(webmcp.callTool('echo', { count: 1 })).rejects.toMatchObject({
      code: 'SERIALIZATION_ERROR',
    })
  },
)

test('a business error object remains a successful callback result', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(
    defineEchoTool(() => ({
      isError: true,
      message: 'Out of stock',
    })),
  )
  expect((await webmcp.callTool('echo', { count: 1 })).value).toEqual({
    isError: true,
    message: 'Out of stock',
  })
  expect(webmcp.getCalls()[0]?.status).toBe('succeeded')
})

test('pre-aborted registration is absent', async ({ webmcp, expect }) => {
  const controller = new AbortController()

  controller.abort('cancelled')
  await expect(
    webmcp.registrar.registerTool(defineEchoTool(), {
      signal: controller.signal,
    }),
  ).rejects.toMatchObject({ code: 'ABORTED', cause: 'cancelled' })
  expect(webmcp.listTools()).toEqual([])
})

test('pre-aborted call never starts the handler', async ({
  webmcp,
  expect,
}) => {
  const execute = vi.fn<ToolDefinition['execute']>(() => 'no')

  await webmcp.registrar.registerTool(defineEchoTool(execute))
  const controller = new AbortController()

  controller.abort()
  await expect(
    webmcp.callTool('echo', { count: 1 }, { signal: controller.signal }),
  ).rejects.toMatchObject({ code: 'ABORTED' })
  expect(execute).not.toHaveBeenCalled()
})

test('unregister does not cancel in-flight execution or remove a replacement', async ({
  webmcp,
  expect,
}) => {
  const registration = new AbortController()
  const result = createDeferred<string>()
  let receivedSignal: AbortSignal | undefined

  await webmcp.registrar.registerTool(
    defineEchoTool((_input, { signal }) => {
      receivedSignal = signal

      return result.promise
    }),
    { signal: registration.signal },
  )
  const pending = webmcp.callTool('echo', { count: 1 })

  await Promise.resolve()
  registration.abort()
  expect(webmcp.listTools()).toEqual([])
  expect(receivedSignal?.aborted).toBe(false)
  await webmcp.registrar.registerTool(defineEchoTool(() => 'new'))
  registration.abort()
  result.resolve('old')
  expect((await pending).value).toBe('old')
  expect((await webmcp.callTool('echo', { count: 1 })).value).toBe('new')
})

test('cancellation settles the call and ignores late callback failure', async ({
  webmcp,
  expect,
}) => {
  const result = createDeferred<string>()
  const controller = new AbortController()
  let receivedSignal: AbortSignal | undefined

  await webmcp.registrar.registerTool(
    defineEchoTool((_input, { signal }) => {
      receivedSignal = signal

      return result.promise
    }),
  )
  const pending = webmcp.callTool(
    'echo',
    { count: 1 },
    { signal: controller.signal },
  )
  const assertion = expect(pending).rejects.toMatchObject({ code: 'ABORTED' })

  await Promise.resolve()
  controller.abort('user cancellation')
  await assertion
  expect(receivedSignal?.aborted).toBe(true)
  result.reject(new Error('late failure'))
  await Promise.resolve()
  expect(webmcp.getCalls()[0]?.errorCode).toBe('ABORTED')
})

test('fake timers advance the testkit timeout and release its timer', async ({
  webmcp,
  expect,
}) => {
  vi.useFakeTimers()

  try {
    await webmcp.registrar.registerTool(
      defineEchoTool(() => Promise.withResolvers().promise),
    )
    const pending = webmcp.callTool('echo', { count: 1 }, { timeoutMs: 20 })
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'TIMED_OUT',
    })

    await vi.advanceTimersByTimeAsync(20)
    await assertion
    expect(vi.getTimerCount()).toBe(0)
    webmcp.assertIdle()
  } finally {
    vi.useRealTimers()
  }
})

test('dispose is idempotent, cancels pending calls and closes registration', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(
    defineEchoTool(() => Promise.withResolvers().promise),
  )
  const pending = webmcp.callTool('echo', { count: 1 })
  const assertion = expect(pending).rejects.toMatchObject({ code: 'DISPOSED' })

  expect(() => webmcp.assertIdle()).toThrow(/still pending/u)
  webmcp.dispose()
  webmcp.dispose()
  await assertion
  expect(webmcp.listTools()).toEqual([])
  await expect(
    webmcp.registrar.registerTool(defineEchoTool()),
  ).rejects.toMatchObject({ code: 'DISPOSED' })
  webmcp.assertIdle()
})

test('invalid per-call timeout fails immediately', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(defineEchoTool())
  await expect(
    webmcp.callTool('echo', { count: 1 }, { timeoutMs: -1 }),
  ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
})
