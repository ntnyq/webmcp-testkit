import { test as baseTest } from '@rstest/core'
import type { TestAPIs } from '@rstest/core'
import type { WebMcpTarget } from '../core/targets/profiles.js'
import type { WebMcpSetupOptions } from '../core/types.js'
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
 * @template T - Protocol selected by the fixture.
 */
export type RstestWebMcpOptions<T extends WebMcpTarget = WebMcpTarget> =
  WebMcpSetupOptions<T>

/**
 * Creates a Rstest test API with an isolated fixture and automatic cleanup.
 * @template T - Protocol snapshot or alias inferred from the setup options.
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
export function createWebMcpTest<T extends WebMcpTarget = 'latest'>(
  options: RstestWebMcpOptions<T> = {},
): TestAPIs<WebMcpFixtures<T>> {
  return baseTest.extend<WebMcpFixtures<T>>({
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
