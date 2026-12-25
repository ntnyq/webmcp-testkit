import assert from 'node:assert/strict'
import { vi } from 'vitest'
import { createMockTool } from 'webmcp-testkit'
import { test } from 'webmcp-testkit/vitest'

const ping = createMockTool({
  name: 'ping',
  description: 'Check connectivity',
  inputSchema: { type: 'object', additionalProperties: false },
  outputSchema: { type: 'string' },
  result: 'pong',
})

test('observes sorted snapshots asynchronously without executing callbacks', async ({
  webmcp,
  expect,
}) => {
  await webmcp.registrar.registerTool(ping)
  const source = webmcp.createToolSource()
  const changes: string[][] = []
  const listener = vi.fn<() => void>()

  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Exercise the onchange property.
  source.onchange = function (event) {
    expect(event.target).toBe(source)
    changes.push(this.tools.map(tool => tool.name))
  }
  source.addEventListener('change', listener, { once: true })
  expect(source.tools).toEqual([])
  await Promise.resolve()
  const first = source.tools

  expect(Object.isFrozen(first)).toBe(true)
  const lifetime = new AbortController()

  await Promise.all(
    ['z', 'a'].map(name =>
      webmcp.toolManager.registerTool(
        { ...ping, name },
        { signal: lifetime.signal },
      ),
    ),
  )
  expect(changes).toEqual([['ping'], ['a', 'ping', 'z']])
  const second = source.tools

  expect(first).toHaveLength(1)
  expect(second).not.toBe(first)
  await expect(webmcp.registrar.registerTool(ping)).rejects.toMatchObject({
    code: 'DUPLICATE_TOOL',
  })
  await expect(
    webmcp.registrar.registerTool({ ...ping, name: 'bad name' }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  expect(source.tools).toBe(second)
  lifetime.abort()
  await webmcp.waitForToolRemoval('a')
  expect(changes).toEqual([['ping'], ['a', 'ping', 'z'], ['ping']])
  expect(listener).toHaveBeenCalledTimes(1)
  expect(webmcp.getCalls()).toEqual([])
})

test('waits for registration and removal and keeps old handles bound to their registration', async ({
  webmcp,
  expect,
}) => {
  const lifetime = new AbortController()
  const source = webmcp.createToolSource()
  const listener = vi.fn<() => void>()

  source.addEventListener('change', listener)
  const finding = webmcp.waitForTool('ping')

  await webmcp.toolManager.registerTool(ping, { signal: lifetime.signal })
  const handle = await finding
  const [original] = source.tools

  assert(original?.inputSchema)
  original.inputSchema['additionalProperties'] = true
  expect(handle.inputSchema).toEqual(ping.inputSchema)
  await expect(original.execute({ bad: true })).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  })
  const pending = handle.execute()
  const removal = webmcp.waitForToolRemoval('ping')

  lifetime.abort()
  await webmcp.registrar.registerTool({ ...ping, execute: () => 'new' })
  await removal
  expect(await pending).toBe('pong')
  await expect(original.execute()).rejects.toMatchObject({
    code: 'TOOL_NOT_FOUND',
  })
  expect(listener).toHaveBeenCalledTimes(2)
  expect(await source.tools[0]?.execute()).toBe('new')
  expect(webmcp).toHaveCalledToolTimes('ping', 4)
  expect(webmcp).toHaveFailedToolCall('ping', 'TOOL_NOT_FOUND')
})

test('aborting a source clears only its observation and emits a final change', async ({
  webmcp,
  expect,
}) => {
  const controller = new AbortController()
  const source = webmcp.createToolSource({ signal: controller.signal })
  const other = webmcp.createToolSource()
  const listener = vi.fn<() => void>()

  source.addEventListener('change', listener)
  await webmcp.registrar.registerTool(ping)
  const [handle] = source.tools

  controller.abort()
  expect(source.tools).toEqual([])
  expect(listener).toHaveBeenCalledTimes(1)
  const stopped = webmcp.createToolSource({ signal: controller.signal })

  await webmcp.registrar.registerTool({ ...ping, name: 'next' })
  expect(listener).toHaveBeenCalledTimes(2)
  expect(stopped.tools).toEqual([])
  expect(source.tools).toEqual([])
  expect(other.tools).toHaveLength(2)
  expect(await handle?.execute()).toBe('pong')
})

test('readiness tracks all holds, including later ones, independently of discovery', async ({
  webmcp,
  expect,
}) => {
  const first = Promise.withResolvers<undefined>()
  const second = Promise.withResolvers<undefined>()
  const ready = vi.fn<() => void>()
  const source = webmcp.createToolSource()

  await webmcp.waitForToolsReady()
  webmcp.toolManager.waitForToolsUntil(first.promise)
  const waiting = webmcp.waitForToolsReady().then(ready)

  webmcp.waitForToolsUntil(second.promise)
  first.reject(new Error('initialization failed'))
  await webmcp.registrar.registerTool(ping)
  expect(await webmcp.waitForTool('ping')).toMatchObject({ name: 'ping' })
  expect(source.tools).toHaveLength(1)
  expect(ready).not.toHaveBeenCalled()
  second.resolve(undefined)
  await waiting
  expect(ready).toHaveBeenCalledOnce()
  expect(webmcp.getCalls()).toEqual([])
})

test('waits clean up timers and listeners on abort, deadline and late settlement', async ({
  webmcp,
  expect,
}) => {
  vi.useFakeTimers()

  try {
    const controller = new AbortController()

    using remove = vi.spyOn(AbortSignal.prototype, 'removeEventListener')
    const wait = webmcp.waitForTool('ping', { signal: controller.signal })

    controller.abort('cancelled')
    await expect(wait).rejects.toMatchObject({
      code: 'ABORTED',
      cause: 'cancelled',
    })
    expect(remove).toHaveBeenCalledOnce()
    await expect(
      webmcp.waitForToolRemoval('ping', { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'ABORTED' })
    await expect(
      webmcp.waitForToolsReady({ timeoutMs: 0 }),
    ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
    const hold = Promise.withResolvers<undefined>()

    webmcp.toolManager.waitForToolsUntil(hold.promise)
    const deadline = expect(
      webmcp.waitForToolsReady({ timeoutMs: 5 }),
    ).rejects.toMatchObject({ code: 'TIMED_OUT' })

    await vi.advanceTimersByTimeAsync(5)
    await deadline
    const ready = webmcp.waitForToolsReady()

    await vi.advanceTimersByTimeAsync(995)
    await ready
    hold.resolve(undefined)
    await Promise.resolve()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

test('disposing rejects outstanding waits and suppresses queued updates', async ({
  webmcp,
  expect,
}) => {
  vi.useFakeTimers()

  try {
    await webmcp.registrar.registerTool(ping)
    const source = webmcp.createToolSource()
    const change = vi.fn<() => void>()

    source.addEventListener('change', change)
    webmcp.waitForToolsUntil(Promise.withResolvers<undefined>().promise)
    const waits = [
      webmcp.waitForTool('missing'),
      webmcp.waitForToolRemoval('ping'),
      webmcp.waitForToolsReady(),
    ]

    webmcp.dispose()
    webmcp.dispose()
    await Promise.all(
      waits.map(async wait => {
        await expect(wait).rejects.toMatchObject({ code: 'DISPOSED' })
      }),
    )
    expect(source.tools).toEqual([])
    expect(change).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(() => webmcp.createToolSource()).toThrow(/disposed/u)
    expect(() =>
      webmcp.toolManager.waitForToolsUntil(Promise.resolve()),
    ).toThrow(/disposed/u)
    await expect(webmcp.waitForTool('ping')).rejects.toMatchObject({
      code: 'DISPOSED',
    })
  } finally {
    vi.useRealTimers()
  }
})

test('checks handle identity after options can replace a tool', async ({
  webmcp,
  expect,
}) => {
  const registration = new AbortController()

  await webmcp.registrar.registerTool(ping, { signal: registration.signal })
  const tool = await webmcp.waitForTool('ping')
  const execute = vi.fn<() => string>(() => 'replacement')
  let replacement: Promise<void> | undefined

  await expect(
    tool.execute(
      {},
      {
        get timeoutMs() {
          registration.abort()
          replacement = webmcp.registrar.registerTool({ ...ping, execute })

          return 50
        },
      },
    ),
  ).rejects.toMatchObject({ code: 'TOOL_NOT_FOUND' })
  await replacement
  expect(execute).not.toHaveBeenCalled()
  expect((await webmcp.callTool('ping')).value).toBe('replacement')
})

test('keeps onchange independent of event listeners and detaches on disposal', async ({
  webmcp,
  expect,
}) => {
  const lifetime = new AbortController()

  using remove = vi.spyOn(AbortSignal.prototype, 'removeEventListener')
  const source = webmcp.createToolSource({ signal: lifetime.signal })
  const listener = vi.fn<() => void>()

  source.addEventListener('change', listener)
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Both listener APIs share a callback.
  source.onchange = listener
  await webmcp.registrar.registerTool(ping)
  expect(listener).toHaveBeenCalledTimes(2)
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Clear only the property listener.
  source.onchange = null
  await webmcp.registrar.registerTool({ ...ping, name: 'next' })
  expect(listener).toHaveBeenCalledTimes(3)
  webmcp.dispose()
  expect(remove).toHaveBeenCalledOnce()
  expect(source.tools).toEqual([])
  expect(listener).toHaveBeenCalledTimes(3)
})
