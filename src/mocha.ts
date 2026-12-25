import { afterEach, beforeEach } from 'mocha'
import { createWebMcpLifecycle } from './createWebMcpLifecycle.js'
import type { WebMcpSetupOptions, WebMcpTestkit } from './types.js'

export type { WebMcpSetupOptions } from './types.js'

/**
 * Registers per-test Mocha hooks in the current suite without choosing an assertion library.
 * @param options - Overrides for the validator and default call timeout.
 * @returns An accessor to call inside a test or a later beforeEach hook.
 */
export function setupWebMcp(
  options: WebMcpSetupOptions = {},
): () => WebMcpTestkit {
  const lifecycle = createWebMcpLifecycle(options)

  beforeEach(lifecycle.beforeEach)
  afterEach(lifecycle.afterEach)

  return lifecycle.getWebMcp
}
