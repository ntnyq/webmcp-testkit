import type { TestContext } from 'node:test'
import type { WebMcpSetupOptions, WebMcpTestkit } from '../core/types.js'
import { createTestScope } from './shared/createWebMcpFixture.js'

export type { WebMcpSetupOptions } from '../core/types.js'

/**
 * Bind an isolated kit to the current node:test context.
 * @param t - Context whose abort signal and after hook control cleanup.
 * @param options - Validation, history and default timeout settings.
 * @returns A fresh kit disposed on abort or during test teardown.
 * @throws WebMcpTestkitError for invalid kit or history options.
 *
 * @example
 *
 * ```typescript
 * import assert from 'node:assert/strict'
 * import { test } from 'node:test'
 * import { setupWebMcp } from 'webmcp-testkit/node'
 *
 * await test('starts empty', t => {
 *   const kit = setupWebMcp(t)
 *
 *   assert.deepEqual(kit.listTools(), [])
 * })
 * ```
 */
export function setupWebMcp(
  t: TestContext,
  options: WebMcpSetupOptions = {},
): WebMcpTestkit {
  const { webmcp, cleanup } = createTestScope(t.signal, options)

  t.after(cleanup)

  return webmcp
}
