import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'

const kits = []
const pending = []

export async function exercise(webmcp, scenario) {
  kits.push(webmcp)
  await webmcp.registrar.registerTool({
    name: 'unfinished',
    description: 'Waiting for disposal',
    execute: () => Promise.withResolvers().promise,
  })
  if (scenario === 'failure') {
    assert.fail('intentional assertion failure')
  }
  pending.push(webmcp.callTool('unfinished').catch(error => error))
  if (scenario === 'timeout') {
    await Promise.withResolvers().promise
  }
}

export async function verifyCleanup() {
  assert.equal(kits.length, 3)
  assert.equal(pending.length, 2)
  for (const error of await Promise.all(pending)) {
    assert.equal(error.code, 'DISPOSED')
  }
  for (const kit of kits) {
    assert.deepEqual(kit.listTools(), [])
    kit.assertIdle()
    await assert.rejects(kit.callTool('unfinished'), { code: 'DISPOSED' })
  }
  writeFileSync('scopes-cleaned', 'true')
}
