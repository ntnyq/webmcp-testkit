import { test as baseTest } from '@rstest/core'
import type { TestAPIs } from '@rstest/core'
import type { WebMcpTestkitOptions } from '../core/types.js'
import { toHaveTool } from '../matchers/toHaveTool.js'
import { createWebMcpFixture } from './shared/createWebMcpFixture.js'
import type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

export type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

export type RstestWebMcpOptions = Partial<WebMcpTestkitOptions>

/**
 * Creates a Rstest test API with an isolated fixture and automatic cleanup.
 * @param options - Overrides for the validator and default call timeout.
 * @returns An extendable Rstest test API with a webmcp fixture.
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
 */
export const test: TestAPIs<WebMcpFixtures> = createWebMcpTest()

export type WebMcpMatchers = { toHaveTool: typeof toHaveTool }

export const webMcpMatchers: WebMcpMatchers = { toHaveTool }

declare module '@rstest/core' {
  interface Matchers<T> {
    toHaveTool: (name: string) => void
  }
}
