import { expect } from '@rstest/core'
import { test, webMcpMatchers } from 'webmcp-testkit/rstest'
import { registerCartTool } from '../cart.ts'

expect.extend(webMcpMatchers)

test('add a book to the cart', async ({ webmcp }) => {
  const state = { quantities: {} }
  const unmount = await registerCartTool(webmcp.registrar, state)

  try {
    expect(webmcp.listTools()).toHaveTool('cart.add')
    await expect(
      webmcp.callTool('cart.add', { sku: 'book', quantity: 0 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await webmcp.callTool('cart.add', { sku: 'book', quantity: 1 })
    expect(state.quantities).toEqual({ book: 1 })
  } finally {
    unmount()
  }

  expect(webmcp.listTools()).not.toHaveTool('cart.add')
})
