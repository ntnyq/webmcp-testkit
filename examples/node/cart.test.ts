import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setupWebMcp } from 'webmcp-testkit/node'
import { registerCartTool } from '../cart.ts'

await test('add a book to the cart', async t => {
  const webmcp = setupWebMcp(t)
  const state = { quantities: {} }
  const unmount = await registerCartTool(webmcp.registrar, state)

  try {
    await assert.rejects(
      webmcp.callTool('cart.add', { sku: 'book', quantity: 0 }),
      { code: 'INVALID_INPUT' },
    )
    await webmcp.callTool('cart.add', { sku: 'book', quantity: 1 })
    assert.deepEqual(state.quantities, { book: 1 })
  } finally {
    unmount()
  }

  assert.deepEqual(webmcp.listTools(), [])
})
