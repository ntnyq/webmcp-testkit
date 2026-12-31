import { afterEach, expect, test, vi } from 'vitest'
import { installWebMcp } from 'webmcp-testkit/browser'

afterEach(() => vi.unstubAllGlobals())

test('installs both ports and releases only properties it owns', async () => {
  const target = {}
  const agent = {}

  vi.stubGlobal('window', target)
  vi.stubGlobal('navigator', agent)
  vi.stubGlobal('document', {})
  const kit = installWebMcp()

  expect(target).toHaveProperty('toolManager', kit.toolManager)
  expect(agent).not.toHaveProperty('modelContext')
  expect(target).toHaveProperty('ToolSource')
  expect(() => installWebMcp()).toThrow(/already installed/u)
  await kit.registrar.registerTool({
    name: 'count',
    description: 'Count',
    execute: () => 1,
  })
  expect((await kit.callTool('count')).value).toBe(1)
  Object.defineProperty(target, 'toolManager', { value: 'replacement' })
  kit.dispose()
  kit.dispose()
  expect(target).toHaveProperty('toolManager', 'replacement')
  expect(agent).not.toHaveProperty('modelContext')
  await expect(kit.callTool('count')).rejects.toMatchObject({
    code: 'DISPOSED',
  })
})

test('preserves inherited APIs and rolls back partial installation', () => {
  const target = {}

  vi.stubGlobal('window', target)
  vi.stubGlobal('document', Object.create({ modelContext: {} }))
  expect(() => installWebMcp()).toThrow(/already installed/u)
  expect(target).not.toHaveProperty('toolManager')
  vi.stubGlobal('document', Object.freeze({}))
  expect(() => installWebMcp({ target: 'draft-2026-12-18' })).toThrow(TypeError)
  expect(target).not.toHaveProperty('toolManager')
})

test.each([
  ['draft-2026-12-10', false, false, true],
  ['chrome-2026-12-13', false, false, true],
  ['draft-2026-12-18', true, false, true],
  ['draft-2026-12-24', true, true, false],
  ['draft-2026-12-29', true, true, false],
  ['chrome-2026-12-24', true, true, false],
] as const)(
  'installs and removes only the %s globals',
  (target, manager, source, context) => {
    const host = {}
    const doc = {}

    vi.stubGlobal('window', host)
    vi.stubGlobal('document', doc)
    const kit = installWebMcp({ target })

    expect('toolManager' in host).toBe(manager)
    expect('ToolSource' in host).toBe(source)
    expect('modelContext' in doc).toBe(context)
    kit.dispose()
    expect(Object.getOwnPropertyNames(host)).toStrictEqual([])
    expect(Object.getOwnPropertyNames(doc)).toStrictEqual([])
  },
)
