import { test as baseTest } from 'vitest'
import type { MatcherState, SyncMatcherResult, TestAPI } from 'vitest'
import type { ToolMetadata, WebMcpTestkitOptions } from '../core/types.js'
import { toolMatchers } from '../matchers/toolMatchers.js'
import type {
  MatcherCollection,
  ToolAssertions,
} from '../matchers/toolMatchers.js'
import { createWebMcpFixture } from './shared/createWebMcpFixture.js'
import type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

export type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

/**
 * Fixture overrides for strict Ajv validation and the 1,000 ms call timeout.
 */
export type VitestWebMcpOptions = Partial<WebMcpTestkitOptions>

/**
 * Creates a Vitest test API with an isolated fixture and automatic cleanup.
 * @param options - Validation, history and default timeout settings.
 * @returns An extendable Vitest test API with a webmcp fixture.
 *
 * @example
 *
 * ```typescript
 * import { expect } from 'vitest'
 * import { createWebMcpTest } from 'webmcp-testkit/vitest'
 *
 * const test = createWebMcpTest({ timeoutMs: 500 })
 *
 * test('starts empty', ({ webmcp }) => {
 *   expect(webmcp.listTools()).toEqual([])
 * })
 * ```
 */
export function createWebMcpTest(
  options: VitestWebMcpOptions = {},
): TestAPI<WebMcpFixtures> {
  return baseTest.extend<WebMcpFixtures>({
    webmcp: createWebMcpFixture(options),
  })
}

/**
 * Vitest with strict JSON Schema 2020-12 validation and a 1,000 ms call timeout.
 *
 * @example
 *
 * ```typescript
 * import { expect } from 'vitest'
 * import { test } from 'webmcp-testkit/vitest'
 *
 * test('starts empty', ({ webmcp }) => {
 *   expect(webmcp.listTools()).toEqual([])
 * })
 * ```
 */
export const test: TestAPI<WebMcpFixtures> = createWebMcpTest()

/**
 * Tool discovery and invocation matchers for explicit expect.extend registration.
 */
type AllMatchers = typeof toolMatchers

/**
 * Also accepts existing registrations containing only toHaveTool.
 */
export type WebMcpMatchers = MatcherCollection<
  Omit<AllMatchers, 'toHaveTool'> & {
    /**
     * Matcher signature for existing metadata list assertions.
     * @param received - Snapshot returned by listTools().
     * @param name - Case-sensitive registration name.
     * @returns The match outcome and failure message.
     */
    toHaveTool: (
      this: MatcherState,
      received: readonly ToolMetadata[],
      name: string,
    ) => SyncMatcherResult
  }
>

/**
 * Registers discovery, call history and idle assertions via expect.extend.
 *
 * @example
 *
 * ```typescript
 * import { expect } from 'vitest'
 * import { webMcpMatchers } from 'webmcp-testkit/vitest'
 *
 * expect.extend(webMcpMatchers)
 * expect([]).not.toHaveTool('ping')
 * ```
 */
export const webMcpMatchers: AllMatchers = toolMatchers

declare module 'vitest' {
  /**
   * Tool assertions available after registering webMcpMatchers.
   */
  interface Matchers<R, T> extends ToolAssertions<R> {
    /**
     * Checks the kit or discovery list for an exact tool name.
     * @param name - Case-sensitive registration name.
     * @returns The host assertion result.
     */
    toHaveTool: (name: string) => R
  }
}
