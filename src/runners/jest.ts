import { afterEach, beforeEach } from '@jest/globals'
import type { MatcherFunction } from 'expect'
import type { WebMcpSetupOptions, WebMcpTestkit } from '../core/types.js'
import { toHaveTool } from '../matchers/toHaveTool.js'
import { createWebMcpLifecycle } from './shared/createWebMcpLifecycle.js'

export type { WebMcpSetupOptions } from '../core/types.js'

/**
 * Registers per-test Jest hooks in the current suite; use with sequential tests.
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

export type WebMcpMatchers = {
  toHaveTool: MatcherFunction<[name: string]>
}

/**
 * Jest metadata matchers, registered explicitly with expect.extend.
 */
export const webMcpMatchers: WebMcpMatchers = { toHaveTool }

declare module 'expect' {
  interface Matchers<R> {
    toHaveTool: (name: string) => R
  }
  interface AsymmetricMatchers {
    toHaveTool: (name: string) => ReturnType<AsymmetricMatchers['anything']>
  }
}
