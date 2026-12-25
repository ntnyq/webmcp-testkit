import { expect, test } from 'vitest'
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const shop = 'https://shop.test'
const vendor = 'https://vendor.test'
const echo = {
  name: 'echo',
  description: 'Echo input',
  execute: (input: unknown) => input,
}

function createDocumentKit(origin: string) {
  return createWebMcpTestkit({ origin, validator: createAjvValidator() })
}

test('requires both grants and pins the original registration', async () => {
  const caller = createDocumentKit(shop)
  const target = createDocumentKit(vendor)
  const other = createDocumentKit(`${shop}:8443`)
  const grant = [shop]
  const accepted = [vendor]
  const registration = new AbortController()
  const source = caller.createToolSource({ target, fromOrigins: accepted })
  const denied = caller.createToolSource({ target })
  const wrongPort = other.createToolSource({ target, fromOrigins: accepted })

  accepted.length = 0
  await target.registrar.registerTool(echo, {
    signal: registration.signal,
    exposedToOrigins: grant,
  })
  grant.length = 0
  expect(denied.tools).toStrictEqual([])
  expect(wrongPort.tools).toStrictEqual([])
  expect(source.tools).toHaveLength(1)
  const handle = source.tools[0]

  expect(await handle?.execute({ value: 2 })).toStrictEqual({ value: 2 })
  expect(caller.getCalls()).toStrictEqual([])
  expect(target.getCalls()).toHaveLength(1)
  expect(target.listTools()[0]).not.toHaveProperty('exposedToOrigins')
  registration.abort()
  await target.registrar.registerTool(echo)
  expect(source.tools).toStrictEqual([])
  await expect(handle?.execute()).rejects.toMatchObject({
    code: 'TOOL_NOT_FOUND',
  })
  target.dispose()
  caller.dispose()
  other.dispose()
})

test('isolates same-origin registries and invalidates handles on caller disposal', async () => {
  const caller = createDocumentKit(shop)
  let reads = 0
  const target = createWebMcpTestkit({
    validator: createAjvValidator(),
    get origin() {
      reads += 1

      return 'https://SHOP.test:443/'
    },
  })
  const source = caller.createToolSource({ target })

  await target.registrar.registerTool(echo)
  const tool = source.tools[0]

  expect(reads).toBe(1)
  expect(caller.listTools()).toStrictEqual([])
  expect(await tool?.execute()).toStrictEqual({})
  caller.dispose()
  expect(source.tools).toStrictEqual([])
  await expect(tool?.execute()).rejects.toMatchObject({ code: 'DISPOSED' })
  expect(target.listTools()).toHaveLength(1)
  target.dispose()
})

test.each([
  '*',
  'null',
  'http://example.org',
  'https://a.test/path',
  'https://user@a.test',
  'https://*.test',
])('rejects invalid origin %s atomically', async origin => {
  const kit = createDocumentKit(shop)

  expect(() => createDocumentKit(origin)).toThrow(
    expect.objectContaining({
      code: 'INVALID_OPTIONS',
    }),
  )
  expect(() => kit.createToolSource({ fromOrigins: [origin] })).toThrow(
    expect.objectContaining({
      code: 'INVALID_OPTIONS',
    }),
  )
  await expect(
    kit.registrar.registerTool(echo, { exposedToOrigins: [origin] }),
  ).rejects.toMatchObject({ code: 'INVALID_OPTIONS' })
  expect(kit.listTools()).toStrictEqual([])
  kit.dispose()
})

test('cancels remote work when the caller closes', async () => {
  const caller = createDocumentKit(shop)
  const target = createDocumentKit(vendor)
  const started = Promise.withResolvers<AbortSignal>()
  const source = caller.createToolSource({ target, fromOrigins: [vendor] })

  await target.registrar.registerTool(
    {
      ...echo,
      execute(_, { signal }) {
        started.resolve(signal)

        return new Promise(() => {})
      },
    },
    { exposedToOrigins: [shop] },
  )
  const pending = source.tools[0]?.execute()
  const signal = await started.promise

  caller.dispose()
  await expect(pending).rejects.toMatchObject({ code: 'ABORTED' })
  expect(signal.aborted).toBe(true)
  target.assertIdle()
  target.dispose()
})

test('validates remote options in the provider and stops on provider disposal', async () => {
  const caller = createDocumentKit(shop)
  const target = createDocumentKit(shop)
  const source = caller.createToolSource({ target })

  expect(() =>
    caller.createToolSource({
      target,
      // @ts-expect-error Exercise invalid JavaScript observer options.
      signal: {},
    }),
  ).toThrow(expect.objectContaining({ code: 'INVALID_OPTIONS' }))
  await target.registrar.registerTool(echo)
  const handle = source.tools[0]
  const options = Object.defineProperty({}, 'timeoutMs', {
    get() {
      throw new Error('unreadable deadline')
    },
  })

  await expect(handle?.execute({}, options)).rejects.toMatchObject({
    code: 'INVALID_OPTIONS',
  })
  await expect(
    handle?.execute({}, { signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: 'ABORTED' })
  expect(target.getCalls().map(call => call.errorCode)).toStrictEqual([
    'INVALID_OPTIONS',
    'ABORTED',
  ])
  target.dispose()
  expect(source.tools).toStrictEqual([])
  await expect(handle?.execute()).rejects.toMatchObject({ code: 'DISPOSED' })
  caller.dispose()
})
