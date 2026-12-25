import { test as baseTest } from '@rstest/core'
import type { TestAPIs } from '@rstest/core'
import type { WebMcpTestkitOptions } from '../core/types.js'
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
export type RstestWebMcpOptions = Partial<WebMcpTestkitOptions>

/**
 * Creates a Rstest test API with an isolated fixture and automatic cleanup.
 * @param options - Validation, history and default timeout settings.
 * @returns An extendable Rstest test API with a webmcp fixture.
 *
 * @example
 *
 * ```typescript
 * import { expect } from '@rstest/core'
 * import { createWebMcpTest } from 'webmcp-testkit/rstest'
 *
 * const test = createWebMcpTest({ timeoutMs: 500 })
 *
 * test('starts empty', ({ webmcp }) => {
 *   expect(webmcp.listTools()).toEqual([])
 * })
 * ```
 */
export function createWebMcpTest(
  options: RstestWebMcpOptions = {},
): TestAPIs<WebMcpFixtures> {
  return baseTest.extend<WebMcpFixtures>({
    webmcp: createWebMcpFixture(options),
  })
}

/**
 * Rstest with strict JSON Schema 2020-12 validation and a 1,000 ms call timeout.
 *
 * @example
 *
 * ```typescript
 * import { expect } from '@rstest/core'
 * import { test } from 'webmcp-testkit/rstest'
 *
 * test('starts empty', ({ webmcp }) => {
 *   expect(webmcp.listTools()).toEqual([])
 * })
 * ```
 */
export const test: TestAPIs<WebMcpFixtures> = createWebMcpTest()

/**
 * Tool discovery and invocation matchers for explicit expect.extend registration.
 */
type AllMatchers = typeof toolMatchers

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
 * import { expect } from '@rstest/core'
 * import { webMcpMatchers } from 'webmcp-testkit/rstest'
 *
 * expect.extend(webMcpMatchers)
 * expect([]).not.toHaveTool('ping')
 * ```
 */
export const webMcpMatchers: AllMatchers = toolMatchers

declare module '@rstest/core' {
  /**
   * Tool assertions available after registering webMcpMatchers.
   */
  interface Matchers<T> extends ToolAssertions<void> {
    /**
     * Checks the kit or discovery list for an exact tool name.
     * @param name - Case-sensitive registration name.
     */
    toHaveTool: (name: string) => void
  }
}
