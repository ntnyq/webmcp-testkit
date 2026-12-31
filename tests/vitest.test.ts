import assert from 'node:assert/strict'
import { afterAll, describe, expectTypeOf, vi } from 'vitest'
import type {
  TargetTestkit,
  ToolCallResult,
  WebMcpTestkit,
} from 'webmcp-testkit'
import { createWebMcpTest, test } from 'webmcp-testkit/vitest'

test('default fixtures read inline registration signals', async ({
  webmcp,
  expect,
}) => {
  const controller = new AbortController()

  await webmcp.toolManager.registerTool({
    name: 'ping',
    execute: () => 'pong',
    signal: controller.signal,
  })
  expect(webmcp.listTools()).toHaveTool('ping')
  controller.abort()
  expect(webmcp.listTools()).toEqual([])
})

createWebMcpTest({ target: 'draft-2026-12-24' })(
  'pinned fixtures read separate registration signals',
  async ({ webmcp, expect }) => {
    const controller = new AbortController()

    await webmcp.toolManager.registerTool(
      { name: 'ping', execute: () => 'pong' },
      { signal: controller.signal },
    )
    expect(webmcp.listTools()).toHaveTool('ping')
    controller.abort()
    expect(webmcp.listTools()).toEqual([])
  },
)

test('fixture owns its registrations', async ({ webmcp, expect }) => {
  expect(webmcp.listTools()).toEqual([])
  await webmcp.registrar.registerTool({
    name: 'owned',
    description: 'Owned by this test',
    execute: () => null,
  })
  expect(webmcp.listTools()).toHaveTool('owned')
})

describe('fixture cleanup', () => {
  let fixture: WebMcpTestkit

  test('fixture is disposed after the test', async ({ webmcp }) => {
    fixture = webmcp
    await webmcp.registrar.registerTool({
      name: 'owned',
      description: 'Removed during teardown',
      execute: () => null,
    })
  })

  afterAll(async () => {
    assert.deepEqual(fixture.listTools(), [])
    await assert.rejects(fixture.callTool('owned'), {
      code: 'DISPOSED',
    })
  })
})

test('matchers inspect metadata without executing tools', async ({
  webmcp,
  expect,
}) => {
  const execute = vi.fn<() => null>(() => null)

  await webmcp.registrar.registerTool({
    name: 'exists',
    description: 'Only discovered',
    execute,
  })
  expect(webmcp.listTools()).toHaveTool('exists')
  expect(webmcp.listTools()).not.toHaveTool('missing')
  expect(() => expect(webmcp.listTools()).toHaveTool('missing')).toThrow(
    /discovered: exists/u,
  )
  expect(() => expect(webmcp.listTools()).not.toHaveTool('exists')).toThrow(
    /not to include exists/u,
  )
  expect(() => expect(null).not.toHaveTool('exists')).toThrow(/listTools/u)
  expect(execute).not.toHaveBeenCalled()
  expect(webmcp.getCalls()).toEqual([])
})

const configuredTest = createWebMcpTest({ timeoutMs: 25 })

configuredTest(
  'configured fixtures honor fake timers and expose typed APIs',
  async ({ webmcp, expect }) => {
    expectTypeOf(webmcp).toEqualTypeOf<TargetTestkit<'latest'>>()
    expectTypeOf(webmcp.callTool).returns.toEqualTypeOf<
      Promise<ToolCallResult>
    >()
    expectTypeOf<ToolCallResult['value']>().toBeUnknown()
    vi.useFakeTimers()

    try {
      await webmcp.registrar.registerTool({
        name: 'wait',
        description: 'Wait until cancelled',
        execute: () => Promise.withResolvers().promise,
      })
      const assertion = expect(webmcp.callTool('wait')).rejects.toMatchObject({
        code: 'TIMED_OUT',
      })

      await vi.advanceTimersByTimeAsync(25)
      await assertion
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  },
)

const extendedTest = test.extend<{ greeting: string }>({ greeting: 'hello' })

extendedTest(
  'fixture composes with application fixtures',
  async ({ greeting, webmcp, expect }) => {
    await webmcp.registrar.registerTool({
      name: 'greet',
      description: 'Return greeting',
      execute: () => greeting,
    })
    expect(await webmcp.callTool('greet')).toEqual({
      serialized: '"hello"',
      value: 'hello',
    })
  },
)
