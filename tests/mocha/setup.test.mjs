import assert from 'node:assert/strict'
import { after, beforeEach, describe, it } from 'mocha'
import { setupWebMcp } from 'webmcp-testkit/mocha'

describe('Mocha integration', () => {
  const getWebMcp = setupWebMcp({ timeoutMs: 20 })
  /** @type {ReturnType<typeof getWebMcp>[]} */
  const instances = []

  beforeEach(() => {
    instances.push(getWebMcp())
  })

  after(() => {
    assert.equal(new Set(instances).size, instances.length)
    assert.throws(getWebMcp, { code: 'NO_ACTIVE_TEST' })

    for (const webmcp of instances) {
      assert.deepEqual(webmcp.listTools(), [])
      webmcp.assertIdle()
    }
  })

  for (const count of [1, 2]) {
    it(`registers the same name in a fresh test: ${count}`, async () => {
      const webmcp = getWebMcp()

      assert.deepEqual(webmcp.listTools(), [])
      assert.deepEqual(webmcp.getCalls(), [])
      await webmcp.registrar.registerTool({
        name: 'echo',
        description: 'Return validated count',
        inputSchema: {
          type: 'object',
          properties: { count: { type: 'integer' } },
          required: ['count'],
        },
        execute: input => input,
      })
      assert.deepEqual(await webmcp.callTool('echo', { count }), {
        serialized: JSON.stringify({ count }),
        value: { count },
      })
      await assert.rejects(webmcp.callTool('echo', { count: '1' }), {
        code: 'INVALID_INPUT',
      })
    })
  }

  it('configured call timeout is separate from the Mocha timeout', async function checkTimeout() {
    this.timeout(1000)
    const webmcp = getWebMcp()

    await webmcp.registrar.registerTool({
      name: 'slow',
      description: 'Never completes',
      execute: () => Promise.withResolvers().promise,
    })
    await assert.rejects(webmcp.callTool('slow'), { code: 'TIMED_OUT' })
    webmcp.assertIdle()
  })

  it('registration cancellation removes tools', async () => {
    const webmcp = getWebMcp()
    const registration = new AbortController()

    await webmcp.registrar.registerTool(
      { name: 'owned', description: 'Owned registration', execute: () => null },
      { signal: registration.signal },
    )
    registration.abort()
    assert.deepEqual(webmcp.listTools(), [])
  })

  describe('nested setup owns another kit', () => {
    const getNestedWebMcp = setupWebMcp()

    it('does not replace the parent suite kit', async () => {
      assert.notEqual(getNestedWebMcp(), getWebMcp())
      await Promise.all(
        [getNestedWebMcp(), getWebMcp()].map(kit =>
          kit.registrar.registerTool({
            name: 'shared-name',
            description: 'Separate scopes',
            execute: () => null,
          }),
        ),
      )
      assert.equal(getNestedWebMcp().listTools().length, 1)
      assert.equal(getWebMcp().listTools().length, 1)
    })
  })
})

describe('custom validation', () => {
  const getWebMcp = setupWebMcp({
    validator: {
      compile: () => () => [{ path: '', keyword: 'custom', message: 'Denied' }],
    },
  })

  it('uses a supplied validator', async () => {
    const webmcp = getWebMcp()

    await webmcp.registrar.registerTool({
      name: 'denied',
      description: 'Custom validation',
      execute: () => null,
    })
    await assert.rejects(webmcp.callTool('denied'), { code: 'INVALID_INPUT' })
  })
})
