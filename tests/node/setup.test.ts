import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setupWebMcp } from 'webmcp-testkit/node'
import { options, verifyIsolation, verifyOptions } from '../runnerContract.ts'

await test(
  'concurrent subtests own independent kits',
  { concurrency: true },
  async t => {
    const tasks = []

    for (const id of [1, 2]) {
      tasks.push(
        t.test(String(id), async child => {
          const kit = setupWebMcp(child)

          await verifyIsolation(kit, id)
          child.after(async () => {
            assert.deepEqual(kit.listTools(), [])
            await assert.rejects(kit.callTool('identity'), { code: 'DISPOSED' })
          })
        }),
      )
    }

    await Promise.all(tasks)
  },
)

await test('custom validator and timeout', async t => {
  await verifyOptions(setupWebMcp(t, options))
})
