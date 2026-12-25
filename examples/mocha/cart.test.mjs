import assert from 'node:assert/strict'
import { it } from 'mocha'
import { setupWebMcp } from 'webmcp-testkit/mocha'

const getWebMcp = setupWebMcp()

it('adds a product to the cart', async () => {
  const webmcp = getWebMcp()
  const cart = []

  await webmcp.registrar.registerTool({
    name: 'cart.add',
    description: 'Add a product to the cart',
    inputSchema: {
      type: 'object',
      properties: { sku: { type: 'string' } },
      required: ['sku'],
    },
    execute(input) {
      cart.push(input['sku'])

      return {
        count: cart.length,
      }
    },
  })
  assert.deepEqual((await webmcp.callTool('cart.add', { sku: 'book' })).value, {
    count: 1,
  })
  assert.deepEqual(cart, ['book'])
})
