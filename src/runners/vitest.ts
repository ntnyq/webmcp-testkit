import { test as baseTest } from 'vitest'
import type { MatcherState, SyncMatcherResult, TestAPI } from 'vitest'
import type { ToolMetadata, WebMcpTestkitOptions } from '../core/types.js'
import { toHaveTool } from '../matchers/toHaveTool.js'
import { createWebMcpFixture } from './shared/createWebMcpFixture.js'
import type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

export type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

export type VitestWebMcpOptions = Partial<WebMcpTestkitOptions>

/**
 * Creates a Vitest test API with an isolated fixture and automatic cleanup.
 * @param options - Overrides for the validator and default call timeout.
 * @returns An extendable Vitest test API with a webmcp fixture.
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
 */
export const test: TestAPI<WebMcpFixtures> = createWebMcpTest()

export type WebMcpMatchers = {
  toHaveTool: (
    this: MatcherState,
    received: readonly ToolMetadata[],
    name: string,
  ) => SyncMatcherResult
}

/**
 * Metadata matchers for explicit expect.extend registration; never execute tools.
 */
export const webMcpMatchers: WebMcpMatchers = { toHaveTool }

declare module 'vitest' {
  interface Matchers<R, T> {
    toHaveTool: (name: string) => R
  }
}
