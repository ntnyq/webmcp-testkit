import { test as baseTest } from 'bun:test'
import type { TestWithContext } from 'bun:test'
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
export type BunWebMcpOptions<T extends WebMcpTarget = WebMcpTarget> =
  WebMcpSetupOptions<T>

/**
 * Creates a Bun test API with an isolated fixture and automatic cleanup.
 * @template T - Protocol snapshot or alias inferred from the setup options.
 * @param options - Validation, history and default timeout settings.
 * @returns An extendable Bun test API with a webmcp fixture.
 *
 * @example
 *
 * ```typescript
 * import { expect } from 'bun:test'
 * import { createWebMcpTest } from 'webmcp-testkit/bun'
 *
 * const test = createWebMcpTest({ timeoutMs: 500 })
 *
 * test('starts empty', ({ webmcp }) => {
 *   expect(webmcp.listTools()).toEqual([])
 * })
 * ```
 */
export function createWebMcpTest<T extends WebMcpTarget = 'latest'>(
  options: BunWebMcpOptions<T> = {},
): TestWithContext<WebMcpFixtures<T>> {
  return baseTest.extend<WebMcpFixtures<T>>({
    webmcp: createWebMcpFixture(options),
  })
}

/**
 * Bun with strict JSON Schema 2020-12 validation and a 1,000 ms call timeout.
 *
 * @example
 *
 * ```typescript
 * import { expect } from 'bun:test'
 * import { test } from 'webmcp-testkit/bun'
 *
 * test('starts empty', ({ webmcp }) => {
 *   expect(webmcp.listTools()).toEqual([])
 * })
 * ```
 */
export const test: TestWithContext<WebMcpFixtures> = createWebMcpTest()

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
 * import { expect } from 'bun:test'
 * import { webMcpMatchers } from 'webmcp-testkit/bun'
 *
 * expect.extend(webMcpMatchers)
 * expect([]).not.toHaveTool('ping')
 * ```
 */
export const webMcpMatchers: AllMatchers = toolMatchers

declare module 'bun:test' {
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
