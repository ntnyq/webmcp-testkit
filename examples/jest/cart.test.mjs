import { expect, test } from '@jest/globals'
import { setupWebMcp, webMcpMatchers } from 'webmcp-testkit/jest'

expect.extend(webMcpMatchers)
const getWebMcp = setupWebMcp()

test('adds a product to the cart', async () => {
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
  expect(webmcp.listTools()).toHaveTool('cart.add')
  expect((await webmcp.callTool('cart.add', { sku: 'book' })).value).toEqual({
    count: 1,
  })
  expect(cart).toEqual(['book'])
})
