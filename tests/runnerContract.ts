import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import type { WebMcpTestkit } from 'webmcp-testkit'

export const options = {
  timeoutMs: 25,
  validator: { compile: () => () => [] },
}

export async function verifyOptions(webmcp: WebMcpTestkit) {
  await webmcp.registrar.registerTool({
    name: 'wait',
    description: 'Custom validator accepts this schema',
    inputSchema: { customKeyword: true },
    execute: (_, { signal }) => delay(250, null, { signal }),
  })
  await assert.rejects(webmcp.callTool('wait'), { code: 'TIMED_OUT' })
}

export async function verifyIsolation(webmcp: WebMcpTestkit, id: number) {
  assert.deepEqual(webmcp.getCalls(), [])
  const source = webmcp.createToolSource()
  const discovery = webmcp.waitForTool('identity')

  await webmcp.registrar.registerTool({
    name: 'identity',
    description: 'Return a test-specific value',
    execute: () => id,
  })
  await delay(10)
  assert.deepEqual(
    source.tools.map(tool => tool.name),
    ['identity'],
  )
  assert.equal(await (await discovery).execute(), id)
  assert.equal(webmcp.getCalls().length, 1)
}
