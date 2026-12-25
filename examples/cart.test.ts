import { test } from 'webmcp-testkit/vitest'
import { registerCartTool } from './cart.js'
import type { CartState } from './cart.js'

test('registration, execution and unmount follow the application lifecycle', async ({
  webmcp,
  expect,
}) => {
  const state: CartState = { quantities: {} }
  const unmount = await registerCartTool(webmcp.registrar, state)

  try {
    expect(webmcp.listTools()).toHaveTool('cart.add')
    const result = await webmcp.callTool('cart.add', {
      sku: 'book',
      quantity: 2,
    })

    expect(result.value).toEqual({ sku: 'book', quantity: 2 })
    expect(state.quantities).toEqual({ book: 2 })
    expect(webmcp.getCalls()).toEqual([
      { id: 1, toolName: 'cart.add', status: 'succeeded' },
    ])
  } finally {
    unmount()
  }

  expect(webmcp.listTools()).not.toHaveTool('cart.add')
})

test('schema violations never mutate the cart', async ({ webmcp, expect }) => {
  const state: CartState = { quantities: {} }
  const unmount = await registerCartTool(webmcp.registrar, state)

  try {
    await expect(
      webmcp.callTool('cart.add', { sku: 'book', quantity: '2' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(state.quantities).toEqual({})
  } finally {
    unmount()
  }
})

test.concurrent.for([1, 2, 3])(
  'concurrent test gets its own registry: %i',
  async (quantity, { webmcp, expect }) => {
    const state: CartState = { quantities: {} }
    const unmount = await registerCartTool(webmcp.registrar, state)

    try {
      expect(
        (await webmcp.callTool('cart.add', { sku: 'book', quantity })).value,
      ).toEqual({ sku: 'book', quantity })
    } finally {
      unmount()
    }
  },
)
