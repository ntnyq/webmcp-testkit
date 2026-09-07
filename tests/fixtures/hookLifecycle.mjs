import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'

export function verifyHookLifecycle({ describe, test, afterAll, setupWebMcp }) {
  const kits = []
  const pending = []

  for (const scenario of ['pending calls', 'original failure', 'runner timeout']) {
    describe(scenario, () => {
      const getWebMcp = setupWebMcp({ timeoutMs: 5000 })
      test(scenario, async () => {
        const webmcp = getWebMcp()
        kits.push(webmcp)
        await webmcp.registrar.registerTool({
          name: 'unfinished', description: 'Waiting for disposal',
          execute: () => Promise.withResolvers().promise,
        })
        if (scenario === 'original failure') {
          throw new Error('intentional assertion failure')
        }
        pending.push(webmcp.callTool('unfinished').catch(error => error))
        if (scenario === 'runner timeout') {
          await Promise.withResolvers().promise
        }
      }, 80)
    })
  }

  afterAll(async () => {
    assert.equal(kits.length, 3)
    assert.equal(pending.length, 2)
    for (const error of await Promise.all(pending)) {
      assert.equal(error.code, 'DISPOSED')
    }
    for (const webmcp of kits) {
      assert.deepEqual(webmcp.listTools(), [])
      webmcp.assertIdle()
    }
    writeFileSync('hooks-cleaned', 'true')
  })
}
