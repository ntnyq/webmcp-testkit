import {
  afterAll,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from '@jest/globals'
import { setupWebMcp, webMcpMatchers } from 'webmcp-testkit/jest'

expect.extend(webMcpMatchers)

describe('Jest integration', () => {
  const getWebMcp = setupWebMcp({ timeoutMs: 25 })
  /** @type {ReturnType<typeof getWebMcp>[]} */
  const instances = []

  beforeEach(() => {
    instances.push(getWebMcp())
  })

  afterAll(() => {
    expect(new Set(instances).size).toBe(instances.length)
    expect(() => getWebMcp()).toThrow(/inside a test/u)

    for (const webmcp of instances) {
      expect(webmcp.listTools()).toEqual([])
      webmcp.assertIdle()
    }
  })

  test.each([1, 2])(
    'registers the same name in a fresh test: %i',
    async count => {
      const webmcp = getWebMcp()

      expect(webmcp.listTools()).toEqual([])
      expect(webmcp.getCalls()).toEqual([])
      await webmcp.registrar.registerTool({
        name: 'echo',
        description: 'Return validated count',
        inputSchema: {
          type: 'object',
          properties: { count: { type: 'integer' } },
          required: ['count'],
        },
        execute: input => input,
      })
      expect(webmcp.listTools()).toHaveTool('echo')
      expect(webmcp.listTools()).not.toHaveTool('missing')
      expect(await webmcp.callTool('echo', { count })).toEqual({
        serialized: JSON.stringify({ count }),
        value: { count },
      })
      await expect(
        webmcp.callTool('echo', { count: '1' }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
      expect(webmcp).toHaveCalledToolTimes('echo', 2)
      expect(webmcp).toHaveFailedToolCall('echo', 'INVALID_INPUT')
      expect({ webmcp }).toEqual({
        webmcp: expect.toHaveSucceededToolCall('echo'),
      })
      expect(webmcp).toBeIdle()
    },
  )

  test('matcher supports negation, asymmetric usage and useful diagnostics', async () => {
    const execute = jest.fn(() => null)
    const webmcp = getWebMcp()

    await webmcp.registrar.registerTool({
      name: 'discovered',
      description: 'Discovery only',
      execute,
    })
    expect({ tools: webmcp.listTools() }).toEqual({
      tools: expect.toHaveTool('discovered'),
    })
    expect(() =>
      expect(webmcp.listTools()).not.toHaveTool('discovered'),
    ).toThrow(/not to include discovered/u)
    expect(() => expect(null).toHaveTool('missing')).toThrow(/listTools/u)
    expect(execute).not.toHaveBeenCalled()
  })

  test('configured call timeout follows Jest fake timers', async () => {
    jest.useFakeTimers()

    try {
      const webmcp = getWebMcp()

      await webmcp.registrar.registerTool({
        name: 'slow',
        description: 'Never completes',
        execute: () => Promise.withResolvers().promise,
      })
      const assertion = expect(webmcp.callTool('slow')).rejects.toMatchObject({
        code: 'TIMED_OUT',
      })

      await jest.advanceTimersByTimeAsync(25)
      await assertion
      expect(jest.getTimerCount()).toBe(0)
    } finally {
      jest.useRealTimers()
    }
  })

  test('registration cancellation removes tools', async () => {
    const webmcp = getWebMcp()
    const registration = new AbortController()

    await webmcp.registrar.registerTool(
      { name: 'owned', description: 'Owned registration', execute: () => null },
      { signal: registration.signal },
    )
    registration.abort()
    expect(webmcp.listTools()).not.toHaveTool('owned')
  })

  describe('nested setup owns another kit', () => {
    const getNestedWebMcp = setupWebMcp()

    test('does not replace the parent suite kit', async () => {
      expect(getNestedWebMcp()).not.toBe(getWebMcp())
      await Promise.all(
        [getNestedWebMcp(), getWebMcp()].map(async kit => {
          await kit.registrar.registerTool({
            name: 'shared-name',
            description: 'Separate scopes',
            execute: () => null,
          })
          expect(kit.listTools()).toHaveTool('shared-name')
        }),
      )
    })
  })
})

describe('custom validation', () => {
  const getWebMcp = setupWebMcp({
    validator: {
      compile: () => () => [{ path: '', keyword: 'custom', message: 'Denied' }],
    },
  })

  test('uses a supplied validator', async () => {
    const webmcp = getWebMcp()

    await webmcp.registrar.registerTool({
      name: 'denied',
      description: 'Custom validation',
      execute: () => null,
    })
    await expect(webmcp.callTool('denied')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      issues: [{ keyword: 'custom' }],
    })
  })
})
