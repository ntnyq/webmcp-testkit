import { test as baseTest } from 'bun:test'
import type { TestWithContext } from 'bun:test'
import type { WebMcpTestkitOptions } from '../core/types.js'
import { toHaveTool } from '../matchers/toHaveTool.js'
import { createWebMcpFixture } from './shared/createWebMcpFixture.js'
import type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

export type { WebMcpFixtures } from './shared/createWebMcpFixture.js'

export type BunWebMcpOptions = Partial<WebMcpTestkitOptions>

/**
 * Creates a Bun test API with an isolated fixture and automatic cleanup.
 * @param options - Overrides for the validator and default call timeout.
 * @returns An extendable Bun test API with a webmcp fixture.
 */
export function createWebMcpTest(
  options: BunWebMcpOptions = {},
): TestWithContext<WebMcpFixtures> {
  return baseTest.extend<WebMcpFixtures>({
    webmcp: createWebMcpFixture(options),
  })
}

/**
 * Bun with strict JSON Schema 2020-12 validation and a 1,000 ms call timeout.
 */
export const test: TestWithContext<WebMcpFixtures> = createWebMcpTest()

export type WebMcpMatchers = { toHaveTool: typeof toHaveTool }

export const webMcpMatchers: WebMcpMatchers = { toHaveTool }

declare module 'bun:test' {
  interface Matchers<T> {
    toHaveTool: (name: string) => void
  }
}
