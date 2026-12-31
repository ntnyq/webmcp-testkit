import type { TestContext } from 'node:test'
import type { WebMcpTarget } from '../core/targets/profiles.js'
import type { TargetTestkit } from '../core/targets/types.js'
import type { WebMcpSetupOptions } from '../core/types.js'
import { createTestScope } from './shared/createWebMcpFixture.js'

export type { WebMcpSetupOptions } from '../core/types.js'

/**
 * Bind an isolated kit to the current node:test context.
 * @param t - Context whose abort signal and after hook control cleanup.
 * @template T - Protocol snapshot or alias inferred from the setup options.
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
export function setupWebMcp<T extends WebMcpTarget = 'latest'>(
  t: TestContext,
  options: WebMcpSetupOptions<T> = {},
): TargetTestkit<T> {
  const { webmcp, cleanup } = createTestScope(t.signal, options)

  t.after(cleanup)

  return webmcp
}
