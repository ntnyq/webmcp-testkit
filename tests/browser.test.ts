import { afterEach, expect, test, vi } from 'vitest'
import { installWebMcp } from 'webmcp-testkit/browser'

afterEach(() => vi.unstubAllGlobals())

test('installs both ports and releases only properties it owns', async () => {
  const target = {}
  const agent = {}

  vi.stubGlobal('window', target)
  vi.stubGlobal('navigator', agent)
  const kit = installWebMcp()

  expect(target).toHaveProperty('toolManager', kit.toolManager)
  expect(agent).toHaveProperty('modelContext', kit.toolManager)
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
  vi.stubGlobal('navigator', Object.create({ modelContext: {} }))
  expect(() => installWebMcp()).toThrow(/already installed/u)
  expect(target).not.toHaveProperty('toolManager')
  vi.stubGlobal('navigator', Object.freeze({}))
  expect(() => installWebMcp()).toThrow(TypeError)
  expect(target).not.toHaveProperty('toolManager')
})
