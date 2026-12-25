import { afterEach, beforeEach } from 'mocha'
import type { WebMcpSetupOptions, WebMcpTestkit } from '../core/types.js'
import { createWebMcpLifecycle } from './shared/createWebMcpLifecycle.js'

export type { WebMcpSetupOptions } from '../core/types.js'

/**
 * Registers per-test Mocha hooks in the current suite without choosing an assertion library.
 * @param options - Validation, history and default timeout settings.
 * @returns An accessor to call inside a test or a later beforeEach hook.
 *
 * @example
 *
 * ```typescript
 * import assert from 'node:assert/strict'
 * import { describe, it } from 'mocha'
 * import { setupWebMcp } from 'webmcp-testkit/mocha'
 *
 * describe('tools', () => {
 *   const getWebMcp = setupWebMcp()
 *
 *   it('starts empty', () => {
 *     assert.deepEqual(getWebMcp().listTools(), [])
 *   })
 * })
 * ```
 */
export function setupWebMcp(
  options: WebMcpSetupOptions = {},
): () => WebMcpTestkit {
  const lifecycle = createWebMcpLifecycle(options)

  beforeEach(lifecycle.beforeEach)
  afterEach(lifecycle.afterEach)

  return lifecycle.getWebMcp
}
