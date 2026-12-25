import type { RegistrarPort } from 'webmcp-testkit'

export interface CartState {
  quantities: Record<string, number>
}

/**
 * Registers an application tool through an injected registration port.
 * @param registrar - Application registration boundary.
 * @param state - Cart state updated by successful calls.
 * @returns Cleanup function for the registration's owner.
 */
export async function registerCartTool(
  registrar: RegistrarPort,
  state: CartState,
): Promise<() => void> {
  const registration = new AbortController()

  await registrar.registerTool(
    {
      name: 'cart.add',
      description:
        'Add between 1 and 10 units of a product to the current cart',
      inputSchema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'object',
        properties: {
          sku: { type: 'string', enum: ['book', 'pen'] },
          quantity: { type: 'integer', minimum: 1, maximum: 10 },
        },
        required: ['sku', 'quantity'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      execute(input, { signal }) {
        signal.throwIfAborted()
        const { sku, quantity } = input

        // Keep validation at the application's external boundary as well.
        if (
          (sku !== 'book' && sku !== 'pen')
          || typeof quantity !== 'number'
          || !Number.isInteger(quantity)
          || quantity < 1
          || quantity > 10
        ) {
          throw new TypeError('Invalid cart input')
        }

        const { quantities } = state

        quantities[sku] = (quantities[sku] ?? 0) + quantity

        return {
          sku,
          quantity: quantities[sku],
        }
      },
    },
    { signal: registration.signal },
  )

  return () => registration.abort()
}
