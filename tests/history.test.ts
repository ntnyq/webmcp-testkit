import assert from 'node:assert/strict'
import { vi } from 'vitest'
import { createMockTool, createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'
import { createWebMcpTest, test } from 'webmcp-testkit/vitest'

const detailed = createWebMcpTest({
  history: { captureInput: true, captureOutput: true, captureTiming: true },
})
const metadata = { name: 'lookup', description: 'Look up a product' }

detailed(
  'captures JSON snapshots independently of caller, callback and reader mutations',
  async ({ webmcp, expect }) => {
    const toJSON = vi.fn<() => object>(() => ({
      id: 1,
      ignored: undefined,
    }))
    const output = { items: [1] }

    await webmcp.registrar.registerTool({
      ...metadata,
      execute(input) {
        Object.assign(input, { id: 2 })

        return output
      },
    })
    const pending = webmcp.callTool('lookup', { toJSON })
    const before = webmcp.getCalls()

    expect(before[0]).toMatchObject({ status: 'pending', input: { id: 1 } })
    expect(before[0]).not.toHaveProperty('durationMs')
    const result = await pending

    output.items.push(2)

    const [record] = webmcp.getCalls()

    assert(result.value !== null && typeof result.value === 'object')
    assert(record?.output !== null && typeof record?.output === 'object')
    assert(record.input !== null && typeof record.input === 'object')
    Object.assign(result.value, { items: [3] })
    Object.assign(record.output, { items: [4] })
    Object.assign(record.input, { id: 5 })

    expect(toJSON).toHaveBeenCalledTimes(1)
    expect(before[0]?.status).toBe('pending')
    expect(webmcp.getCalls()[0]).toMatchObject({
      input: { id: 1 },
      output: { items: [1] },
      status: 'succeeded',
    })
  },
)

detailed(
  'matches metadata, exact inputs and retained outcomes',
  async ({ webmcp, expect }) => {
    await webmcp.toolManager.registerTool(
      createMockTool({
        ...metadata,
        annotations: { effectHint: 'none', audienceHint: 'user' },
        inputSchema: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'number' } },
        },
        result: null,
      }),
    )
    expect(webmcp).toHaveTool('lookup')
    expect(webmcp.listTools()).toHaveToolCount(1)
    expect(webmcp).toHaveToolMatching('lookup', {
      annotations: { effectHint: 'none' },
    })
    expect(webmcp).not.toHaveToolMatching('lookup', {
      annotations: { effectHint: 'modifies' },
    })
    expect(webmcp).not.toHaveCalledTool('lookup')
    await webmcp.callTool('lookup', { id: 1, tags: ['x', 'y'] })
    await expect(webmcp.callTool('lookup')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })
    expect(webmcp).toHaveCalledTool('lookup')
    expect(webmcp).toHaveCalledToolTimes('lookup', 2)
    expect(webmcp).toHaveCalledToolWith('lookup', { tags: ['x', 'y'], id: 1 })
    expect(webmcp).not.toHaveCalledToolWith('lookup', { id: 1 })
    expect(webmcp).toHaveCalledToolWith('lookup', {})
    expect(webmcp).toHaveSucceededToolCall('lookup')
    expect(webmcp).toHaveFailedToolCall('lookup')
    expect(webmcp).toHaveFailedToolCall('lookup', 'INVALID_INPUT')
    expect(webmcp).not.toHaveFailedToolCall('lookup', 'INVALID_OUTPUT')
    expect(webmcp.getCalls()[0]?.output).toBeNull()
    expect(webmcp.getCalls()[1]).not.toHaveProperty('output')
    expect(webmcp).toBeIdle()
  },
)

test('keeps payloads private by default and reports unavailable inputs', async ({
  webmcp,
  expect,
}) => {
  const error = new Error('offline')

  await webmcp.registrar.registerTool(createMockTool({ ...metadata, error }))
  await expect(webmcp.callTool('lookup')).rejects.toMatchObject({
    code: 'EXECUTION_FAILED',
    cause: error,
  })
  expect(webmcp.getCalls()).toEqual([
    {
      id: 1,
      toolName: 'lookup',
      status: 'failed',
      errorCode: 'EXECUTION_FAILED',
    },
  ])
  expect(() => expect(webmcp).not.toHaveCalledToolWith('lookup', {})).toThrow(
    /captureInput/u,
  )
  expect(() => expect(null).not.toHaveCalledTool('lookup')).toThrow(/getCalls/u)
  expect(() => expect(webmcp).toHaveToolCount(-1)).toThrow(/integer/u)
})

const limited = createWebMcpTest({ history: { maxEntries: 1 } })

limited(
  'evicted calls remain cancellable and visible to idle checks',
  async ({ webmcp, expect }) => {
    await webmcp.registrar.registerTool(
      createMockTool({ ...metadata, delayMs: 100, result: true }),
    )
    const pending = webmcp.callTool('lookup')

    await expect(webmcp.callTool('missing')).rejects.toMatchObject({
      code: 'TOOL_NOT_FOUND',
    })
    expect(webmcp).not.toHaveCalledTool('lookup')
    expect(webmcp).not.toBeIdle()
    expect(() => webmcp.assertIdle()).toThrow(/lookup \(#1\)/u)
    await expect(webmcp.callTool('missing')).rejects.toMatchObject({
      code: 'TOOL_NOT_FOUND',
    })
    webmcp.dispose()
    await expect(pending).rejects.toMatchObject({ code: 'DISPOSED' })
    expect(webmcp.getCalls()).toMatchObject([{ id: 3, toolName: 'missing' }])
    expect(webmcp).toBeIdle()
  },
)

detailed(
  'delayed mocks release timers on success, timeout and cancellation',
  async ({ webmcp, expect }) => {
    vi.useFakeTimers()

    try {
      await webmcp.registrar.registerTool(
        createMockTool({ ...metadata, delayMs: 50, result: 42 }),
      )
      const start = Date.now()
      const call = webmcp.callTool('lookup')

      await vi.advanceTimersByTimeAsync(50)
      expect((await call).value).toBe(42)
      expect(webmcp.getCalls()[0]).toMatchObject({
        startedAt: start,
        durationMs: 50,
        output: 42,
      })
      const timeout = expect(
        webmcp.callTool('lookup', {}, { timeoutMs: 5 }),
      ).rejects.toMatchObject({ code: 'TIMED_OUT' })

      await vi.advanceTimersByTimeAsync(5)
      await timeout
      expect(webmcp.getCalls()[1]?.durationMs).toBe(5)
      const controller = new AbortController()
      const aborted = webmcp.callTool(
        'lookup',
        {},
        { signal: controller.signal },
      )

      await vi.advanceTimersByTimeAsync(1)
      controller.abort()
      await expect(aborted).rejects.toMatchObject({ code: 'ABORTED' })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  },
)

test('rejects invalid history and mock settings', ({ expect }) => {
  for (const maxEntries of [0, -1, 1.5, Infinity]) {
    expect(() =>
      createWebMcpTestkit({
        validator: createAjvValidator(),
        history: { maxEntries },
      }),
    ).toThrow(/maxEntries/u)
  }

  expect(() =>
    createMockTool({ ...metadata, result: true, delayMs: -1 }),
  ).toThrow(/delayMs/u)
  expect(() =>
    // @ts-expect-error A mock cannot both return and throw.
    createMockTool({ ...metadata, result: true, error: new Error('offline') }),
  ).toThrow(/exactly one/u)
})

detailed(
  'only records values that cross the JSON boundary successfully',
  async ({ webmcp, expect }) => {
    await webmcp.registrar.registerTool(
      createMockTool({
        ...metadata,
        outputSchema: { type: 'number' },
        result: 'wrong',
      }),
    )
    const toJSON = vi.fn<() => object>(() => ({}))

    await expect(webmcp.callTool('missing', { toJSON })).rejects.toMatchObject({
      code: 'TOOL_NOT_FOUND',
    })
    expect(toJSON).not.toHaveBeenCalled()
    await expect(webmcp.callTool('lookup', { id: 1n })).rejects.toMatchObject({
      code: 'SERIALIZATION_ERROR',
    })
    await expect(webmcp.callTool('lookup', { id: 2 })).rejects.toMatchObject({
      code: 'INVALID_OUTPUT',
    })
    const records = webmcp.getCalls()

    expect(records[0]).not.toHaveProperty('input')
    expect(records[1]).not.toHaveProperty('input')
    expect(records[2]?.input).toEqual({ id: 2 })
    expect(records[2]).not.toHaveProperty('output')
  },
)
