import { afterEach, beforeEach } from '@jest/globals'
import type { AsymmetricMatcher, MatcherFunction } from 'expect'
import type { WebMcpTarget } from '../core/targets/profiles.js'
import type { TargetTestkit } from '../core/targets/types.js'
import type { WebMcpSetupOptions } from '../core/types.js'
import { toolMatchers } from '../matchers/toolMatchers.js'
import type {
  MatcherArgs,
  MatcherCollection,
  ToolAssertions,
} from '../matchers/toolMatchers.js'
import { createWebMcpLifecycle } from './shared/createWebMcpLifecycle.js'

export type { WebMcpSetupOptions } from '../core/types.js'

/**
 * Registers per-test Jest hooks in the current suite; use with sequential tests.
 * @template T - Protocol snapshot or alias inferred from the setup options.
 * @param options - Validation, history and default timeout settings.
 * @returns An accessor to call inside a test or a later beforeEach hook.
 *
 * @example
 *
 * ```typescript
 * import { expect, test } from '@jest/globals'
 * import { setupWebMcp, webMcpMatchers } from 'webmcp-testkit/jest'
 *
 * expect.extend(webMcpMatchers)
 * const getWebMcp = setupWebMcp()
 *
 * test('starts empty', () => {
 *   expect(getWebMcp().listTools()).not.toHaveTool('ping')
 * })
 * ```
 */
export function setupWebMcp<T extends WebMcpTarget = 'latest'>(
  options: WebMcpSetupOptions<T> = {},
): () => TargetTestkit<T> {
  const lifecycle = createWebMcpLifecycle(options)

  beforeEach(lifecycle.beforeEach)
  afterEach(lifecycle.afterEach)

  return lifecycle.getWebMcp
}

/**
 * Tool discovery and invocation matchers for explicit expect.extend registration.
 */
type AllMatchers = {
  [K in keyof MatcherArgs]: MatcherFunction<MatcherArgs[K]>
}

/**
 * Also accepts existing registrations containing only toHaveTool.
 */
export type WebMcpMatchers = MatcherCollection<AllMatchers>

/**
 * Registers discovery, call history and idle assertions via expect.extend.
 *
 * @example
 *
 * ```typescript
 * import { expect } from '@jest/globals'
 * import { webMcpMatchers } from 'webmcp-testkit/jest'
 *
 * expect.extend(webMcpMatchers)
 * expect([]).not.toHaveTool('ping')
 * ```
 */
export const webMcpMatchers: AllMatchers = toolMatchers

declare module 'expect' {
  /**
   * Tool assertions available after registering webMcpMatchers.
   */
  interface Matchers<R> extends ToolAssertions<R> {
    /**
     * Checks the kit or discovery list for an exact tool name.
     * @param name - Case-sensitive registration name.
     * @returns The host assertion result.
     */
    toHaveTool: (name: string) => R
  }
  /**
   * Tool assertions for nested Jest expectations.
   */
  interface AsymmetricMatchers extends ToolAssertions<
    AsymmetricMatcher<unknown>
  > {
    /**
     * Matches a kit or discovery list containing the named tool.
     * @param name - Case-sensitive registration name.
     * @returns An asymmetric matcher for nested expectations.
     */
    toHaveTool: (name: string) => ReturnType<AsymmetricMatchers['anything']>
  }
}
