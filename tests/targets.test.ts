import assert from 'node:assert/strict'
import { expect, test, vi } from 'vitest'
import {
  createWebMcpTestkit,
  DEFAULT_TARGET,
  TARGET_ALIASES,
} from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'
import { createWebMcpTest } from 'webmcp-testkit/vitest'

const validator = createAjvValidator()
const flat = {
  name: 'echo',
  description: 'Echo',
  execute: (input: object) => input,
}
const nested = {
  name: 'echo',
  naturalLanguageProperties: {
    description: 'Echo',
    inputSchema: {},
    outputSchema: {},
  },
  execute: flat.execute,
}

test('resolves the plugin aliases without exposing both registration APIs', () => {
  const kit = createWebMcpTestkit({ validator })

  expect(DEFAULT_TARGET).toBe('latest')
  expect(TARGET_ALIASES).toStrictEqual({
    latest: 'draft-2026-12-29',
    'chrome-latest': 'chrome-2026-12-24',
  })
  expect(kit.target).toBe(TARGET_ALIASES.latest)
  expect(kit.toolManager).not.toBe(kit.registrar)
  expect(kit).not.toHaveProperty('modelContext')
  expect(kit.toolManager).not.toHaveProperty('ontoolactivated')
  kit.dispose()
})

test.each(['draft-2026-11-24', 'constructor', '__proto__', '', null])(
  'rejects target %j',
  target => {
    // @ts-expect-error Exercise untyped options.
    expect(() => createWebMcpTestkit({ target, validator })).toThrow(
      expect.objectContaining({ code: 'INVALID_OPTIONS' }),
    )
  },
)

test.each([
  ['chrome-2026-12-13', 'chrome-2026-12-13', 'ok'],
  ['draft-2026-12-10', 'draft-2026-12-10', '"ok"'],
] as const)(
  'binds %s execution to a live handle',
  async (target, snapshot, result) => {
    const kit = createWebMcpTestkit({
      target,
      validator,
      origin: 'https://shop.test',
    })
    const context = kit.modelContext
    const changes = vi.fn<() => void>()

    context.addEventListener('toolchange', changes)
    const controller = new AbortController()

    expect(kit).not.toHaveProperty('toolManager')
    expect(kit.target).toBe(snapshot)
    await context.registerTool(
      { ...flat, annotations: { debugging: true } },
      { signal: controller.signal },
    )
    const [tool] = await context.getTools()

    assert(tool)
    expect(tool).toMatchObject({
      source: null,
      origin: 'https://shop.test',
      title: '',
      annotations: { debugging: true, readOnlyHint: false },
      inputSchema: null,
      outputSchema: null,
    })
    expect(tool).not.toHaveProperty('execute')
    expect(Object.isFrozen(tool)).toBe(true)
    await expect(context.executeTool(tool)).resolves.toBe('{}')
    await expect(context.executeTool(tool, [1])).resolves.toBe('[1]')
    await expect(context.executeTool({ ...tool })).rejects.toThrow(TypeError)
    await expect(
      context.executeTool(tool, { toJSON: () => 42 }),
    ).rejects.toThrow(TypeError)
    controller.abort()
    await context.registerTool({ ...flat, execute: () => 'ok' })
    expect(changes).toHaveBeenCalledTimes(3)
    await expect(context.executeTool(tool)).rejects.toMatchObject({
      name: 'NotFoundError',
    })
    const [replacement] = await context.getTools()

    assert(replacement)
    await expect(context.executeTool(replacement)).resolves.toBe(result)
    await expect(kit.callTool('echo')).resolves.toStrictEqual({
      value: 'ok',
      serialized: '"ok"',
    })
    kit.dispose()
  },
)

test('routes readiness, change and cancellation to the split receivers', async () => {
  const kit = createWebMcpTestkit({ validator, target: 'draft-2026-12-18' })
  const { modelContext, toolManager } = kit

  expect(modelContext).not.toHaveProperty('executeTool')
  expect(modelContext).not.toHaveProperty('registerTool')
  expect(toolManager).not.toHaveProperty('ontoolchange')
  const activated = Promise.withResolvers<string>()
  const cancelled = vi.fn<() => void>()
  const change = vi.fn<() => void>()

  modelContext.ontoolchange = change
  toolManager.ontoolactivated = event => activated.resolve(event.toolName)
  toolManager.addEventListener('toolcancel', cancelled)
  toolManager.waitForToolsUntil(
    toolManager.registerTool({
      ...nested,
      execute: () => new Promise(() => {}),
    }),
  )
  await kit.waitForToolsReady()
  expect(change).toHaveBeenCalledOnce()
  const [tool] = await modelContext.getTools()

  assert(tool)
  const controller = new AbortController()
  const pending = tool.execute(undefined, { signal: controller.signal })

  expect(await activated.promise).toBe('echo')
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(cancelled).toHaveBeenCalledOnce()
  expect(kit.getCalls()[0]?.errorCode).toBe('ABORTED')
  await toolManager.registerTool({ name: 'ping', execute: () => 'pong' })
  const [, ping] = await modelContext.getTools()

  assert(ping)
  expect(ping.description).toBe('')
  await expect(ping.execute()).resolves.toBe('"pong"')
  await expect({ ...ping }.execute()).rejects.toThrow(TypeError)
  kit.dispose()
})

test('checks annotation vocabularies, layouts and exposure grants', async () => {
  const kit = createWebMcpTestkit({ validator, origin: 'https://shop.test' })
  const old = createWebMcpTestkit({
    validator,
    target: 'chrome-2026-12-13',
    origin: 'https://cart.test',
  })

  // @ts-expect-error Flat metadata belongs to document registration.
  await expect(kit.toolManager.registerTool(flat)).rejects.toMatchObject({
    code: 'INVALID_TOOL',
  })
  await expect(
    kit.toolManager.registerTool({
      ...nested,
      naturalLanguageProperties: {
        ...nested.naturalLanguageProperties,
        // @ts-expect-error Only enum hints are supported on latest.
        annotations: { debugging: true },
      },
    }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  await expect(
    old.modelContext.registerTool({
      ...flat,
      // @ts-expect-error Document registration expects boolean hints.
      annotations: { effectHint: 'none' },
    }),
  ).rejects.toMatchObject({ code: 'INVALID_TOOL' })
  await expect(
    kit.toolManager.registerTool({
      ...nested,
      composedUnderAncestorOrigins: ['*', 'https://shop.test'],
    }),
  ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  await expect(
    // @ts-expect-error The old spelling is unavailable on latest.
    kit.toolManager.registerTool({ ...nested, exposedTo: [] }),
  ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  await kit.toolManager.registerTool({
    ...nested,
    composedUnderAncestorOrigins: ['*'],
  })
  await old.modelContext.registerTool(flat, {
    exposedTo: ['https://shop.test'],
  })
  const source = kit.createToolSource({
    target: old,
    fromOrigins: ['https://cart.test'],
  })

  await Promise.resolve()
  expect(source.tools[0]?.name).toBe('echo')
  old.dispose()
  kit.dispose()
})

createWebMcpTest({ target: 'chrome-latest' })(
  'passes a target through the runner fixture',
  ({ webmcp, expect: check }) => {
    check(webmcp.target).toBe('chrome-2026-12-24')
    check(webmcp.toolManager).toHaveProperty('registerTool')
    check(webmcp).not.toHaveProperty('modelContext')
  },
)

test('keeps protocol errors separate from history and rejects foreign handles', async () => {
  const first = createWebMcpTestkit({ validator, target: 'chrome-2026-12-13' })
  const second = createWebMcpTestkit({ validator, target: 'chrome-2026-12-13' })
  const reason = new Error('callback failure')

  await first.modelContext.registerTool({
    ...flat,
    execute() {
      throw reason
    },
  })
  await second.modelContext.registerTool(flat)
  const [tool] = await first.modelContext.getTools()

  assert(tool)
  await expect(second.modelContext.executeTool(tool)).rejects.toThrow(TypeError)
  expect(second.getCalls()).toHaveLength(0)
  await expect(first.modelContext.executeTool(tool)).rejects.toMatchObject({
    name: 'OperationError',
  })
  expect(first.getCalls()[0]?.errorCode).toBe('EXECUTION_FAILED')
  await expect(first.callTool('echo')).rejects.toMatchObject({
    code: 'EXECUTION_FAILED',
    cause: reason,
  })
  first.dispose()
  second.dispose()
})

test('keeps helper fixtures available when the manager requires nested schemas', async () => {
  const kit = createWebMcpTestkit({ validator })

  await expect(
    kit.toolManager.registerTool({
      name: 'missing',
      // @ts-expect-error Both schemas are required when metadata is present.
      naturalLanguageProperties: {
        description: 'Missing output',
        inputSchema: {},
      },
      execute: () => true,
    }),
  ).rejects.toMatchObject({ code: 'INVALID_SCHEMA' })
  await kit.toolManager.registerTool(nested)
  await expect(kit.registrar.registerTool(flat)).rejects.toMatchObject({
    code: 'DUPLICATE_TOOL',
  })
  // @ts-expect-error Web IDL requires the readiness argument.
  expect(() => kit.toolManager.waitForToolsUntil()).toThrow(TypeError)
  kit.dispose()
})

test('the shared registrar uses only separate lifetime and origin options', async () => {
  const provider = createWebMcpTestkit({
    validator,
    origin: 'https://cart.test',
  })
  const consumer = createWebMcpTestkit({
    validator,
    origin: 'https://shop.test',
  })
  const inline = new AbortController()
  const separate = new AbortController()

  try {
    const source = consumer.createToolSource({
      target: provider,
      fromOrigins: ['https://cart.test'],
    })
    const tool = {
      ...nested,
      signal: inline.signal,
      exposedToOrigins: ['https://shop.test'],
    }

    // @ts-expect-error JavaScript can supply inline options that the registrar ignores.
    await provider.registrar.registerTool(tool, { signal: separate.signal })
    await provider.registrar.registerTool(
      { ...nested, name: 'shared' },
      {
        signal: separate.signal,
        exposedToOrigins: ['https://shop.test'],
      },
    )
    inline.abort()
    await Promise.resolve()
    expect(provider.listTools()).toHaveLength(2)
    expect(source.tools.map(item => item.name)).toStrictEqual(['shared'])
    separate.abort()
    await Promise.resolve()
    expect(provider.listTools()).toHaveLength(0)
    expect(source.tools).toHaveLength(0)
  } finally {
    provider.dispose()
    consumer.dispose()
  }
})

test('reads only separate registration options on the December 24 draft', async () => {
  const kit = createWebMcpTestkit({ validator, target: 'draft-2026-12-24' })
  const inline = new AbortController()
  const separate = new AbortController()

  try {
    const tool = { ...nested, signal: inline.signal }

    // @ts-expect-error The earlier draft ignores inline registration options.
    await kit.toolManager.registerTool(tool, { signal: separate.signal })
    inline.abort()
    expect(kit.listTools()).toHaveLength(1)
    separate.abort()
    expect(kit.listTools()).toHaveLength(0)
  } finally {
    kit.dispose()
  }
})

test.each([
  ['latest', 'draft-2026-12-29'],
  ['draft-2026-12-29', 'draft-2026-12-29'],
  ['chrome-latest', 'chrome-2026-12-24'],
  ['chrome-2026-12-24', 'chrome-2026-12-24'],
] as const)(
  '%s reads only inline origin grants and registration signals',
  async (target, snapshot) => {
    const provider = createWebMcpTestkit({
      target,
      validator,
      origin: 'https://cart.test',
    })
    const consumer = createWebMcpTestkit({
      validator,
      origin: 'https://shop.test',
    })
    const source = consumer.createToolSource({
      target: provider,
      fromOrigins: ['https://cart.test'],
    })
    const inline = new AbortController()
    const extra = new AbortController()
    const { toolManager } = provider

    try {
      expect(provider.target).toBe(snapshot)
      await expect(
        toolManager.registerTool({
          ...nested,
          composedUnderAncestorOrigins: ['*', 'https://shop.test'],
        }),
      ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
      await expect(
        toolManager.registerTool({ ...nested, exposedToOrigins: ['*'] }),
      ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
      const options = {
        signal: extra.signal,
        exposedToOrigins: ['https://shop.test'],
      }

      // @ts-expect-error Single-dictionary receivers ignore the second argument from JavaScript.
      await toolManager.registerTool({ ...nested, name: 'private' }, options)
      await toolManager.registerTool({
        ...nested,
        naturalLanguageProperties: {
          ...nested.naturalLanguageProperties,
          annotations: { effectHint: 'none' },
        },
        signal: inline.signal,
        exposedToOrigins: ['https://shop.test'],
        composedUnderAncestorOrigins: ['*'],
      })
      extra.abort()
      await Promise.resolve()
      expect(provider.listTools().map(tool => tool.name)).toStrictEqual([
        'echo',
        'private',
      ])
      expect(source.tools.map(tool => tool.name)).toStrictEqual(['echo'])
      await expect(
        source.tools[0]?.execute({ count: 2 }),
      ).resolves.toStrictEqual({
        count: 2,
      })
      inline.abort()
      await Promise.resolve()
      expect(source.tools).toHaveLength(0)
      expect(provider.listTools().map(tool => tool.name)).toStrictEqual([
        'private',
      ])
    } finally {
      provider.dispose()
      consumer.dispose()
    }
  },
)
