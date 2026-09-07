import { test as baseTest } from 'vitest'
import type { MatcherState, SyncMatcherResult, TestAPI } from 'vitest'
import { createAjvValidator } from './ajv.js'
import { createWebMcpTestkit } from './createWebMcpTestkit.js'
import { toHaveTool } from './toHaveTool.js'
import type {
  ToolMetadata,
  WebMcpTestkit,
  WebMcpTestkitOptions,
} from './types.js'

export interface WebMcpFixtures {
  webmcp: WebMcpTestkit
}

export type VitestWebMcpOptions = Partial<WebMcpTestkitOptions>

/**
 * Creates a Vitest test API with an isolated fixture and automatic cleanup.
 * @param options - Overrides for the validator and default call timeout.
 * @returns An extendable Vitest test API with a webmcp fixture.
 */
export function createWebMcpTest(
  options: VitestWebMcpOptions = {},
): TestAPI<WebMcpFixtures> {
  const { validator, timeoutMs } = options
  return baseTest.extend<WebMcpFixtures>({
    webmcp: async ({ signal }, use) => {
      const webmcp = createWebMcpTestkit({
        validator: validator ?? createAjvValidator(),
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      })
      const onAbort = () => webmcp.dispose()
      signal.addEventListener('abort', onAbort, { once: true })
      if (signal.aborted) {
        onAbort()
      }
      try {
        await use(webmcp)
      } finally {
        signal.removeEventListener('abort', onAbort)
        try {
          webmcp.assertIdle()
        } finally {
          webmcp.dispose()
        }
      }
    },
  })
}

/**
 * Vitest with strict JSON Schema 2020-12 validation and a 1,000 ms call timeout.
 */
export const test: TestAPI<WebMcpFixtures> = createWebMcpTest()

// oxlint-disable-next-line typescript/consistent-type-definitions -- A type alias satisfies Vitest's matcher record without a catch-all index signature.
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
