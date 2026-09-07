import { createAjvValidator } from './ajv.js'
import { createWebMcpTestkit } from './createWebMcpTestkit.js'
import { WebMcpTestkitError } from './errors.js'
import type { WebMcpSetupOptions, WebMcpTestkit } from './types.js'

/**
 * Owns one suite's sequential per-test kit, including runner timeout cleanup.
 * @param options - Default validation and timeout settings captured at setup.
 * @returns Hook callbacks and an accessor valid only while a test is active.
 */
export function createWebMcpLifecycle(options: WebMcpSetupOptions) {
  const { validator, timeoutMs } = options
  let activeKit: WebMcpTestkit | undefined

  return {
    beforeEach(): void {
      if (activeKit) {
        throw new WebMcpTestkitError(
          'OVERLAPPING_TESTS',
          'WebMCP hooks require sequential tests within this suite',
        )
      }
      activeKit = createWebMcpTestkit({
        validator: validator ?? createAjvValidator(),
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      })
    },

    afterEach(): void {
      const webmcp = activeKit
      activeKit = undefined
      if (!webmcp) {
        return
      }
      try {
        webmcp.assertIdle()
      } finally {
        webmcp.dispose()
      }
    },

    getWebMcp(): WebMcpTestkit {
      if (!activeKit) {
        throw new WebMcpTestkitError(
          'NO_ACTIVE_TEST',
          'Get the WebMCP kit inside a test or per-test hook after setupWebMcp(); concurrent tests are not supported by these hooks',
        )
      }
      return activeKit
    },
  }
}
