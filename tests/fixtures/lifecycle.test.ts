import { afterAll } from 'vitest'
import type { WebMcpTestkit } from 'webmcp-testkit'
import { test } from 'webmcp-testkit/vitest'

let fixture: WebMcpTestkit | undefined
let pending: Promise<unknown> | undefined

test('pending calls fail fixture teardown', async ({ webmcp }) => {
  fixture = webmcp
  await webmcp.registrar.registerTool({
    name: 'leaked', description: 'Never settles without cancellation',
    execute: () => Promise.withResolvers().promise,
  })
  // Intentionally leave work pending but handle its rejection to test teardown.
  pending = webmcp.callTool('leaked').catch(error => error)
})

afterAll(async () => {
  const error = await pending
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'DISPOSED') {
    throw new Error('Fixture did not cancel the pending call')
  }
  if (fixture?.listTools().length !== 0) {
    throw new Error('Fixture did not remove registrations')
  }
  fixture.assertIdle()
  writeFileSync('lifecycle-cleaned', 'true')
})
import { writeFileSync } from 'node:fs'
