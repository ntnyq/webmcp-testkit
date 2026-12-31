import { WebMcpTestkitError } from '../../core/errors.js'
import type { WebMcpTarget } from '../../core/targets/profiles.js'
import type { TargetTestkit } from '../../core/targets/types.js'
import type { WebMcpSetupOptions } from '../../core/types.js'
import { createRunnerTestkit } from './createRunnerTestkit.js'

/**
 * Owns one suite's sequential per-test kit, including runner timeout cleanup.
 * @template T - Protocol snapshot or alias inferred from the setup options.
 * @param options - Default validation, history and timeout settings captured at setup.
 * @returns Hook callbacks and an accessor valid only while a test is active.
 */
export function createWebMcpLifecycle<T extends WebMcpTarget>(
  options: WebMcpSetupOptions<T>,
) {
  const defaults = { ...options }
  let activeKit: TargetTestkit<T> | undefined

  /**
   * Allocates one kit for the next sequential test.
   * @throws WebMcpTestkitError for overlapping tests or invalid kit options.
   */
  function beforeEach() {
    if (activeKit) {
      throw new WebMcpTestkitError(
        'OVERLAPPING_TESTS',
        'WebMCP hooks require sequential tests within this suite',
      )
    }

    activeKit = createRunnerTestkit(defaults)
  }

  /**
   * Releases the active kit even when the idle check fails.
   * @throws WebMcpTestkitError with PENDING_CALLS for unfinished invocations.
   */
  function afterEach() {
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
  }

  /**
   * Reads the kit for the current hook or test.
   * @returns The active kit for this suite.
   * @throws WebMcpTestkitError with NO_ACTIVE_TEST outside the test lifetime.
   */
  function getWebMcp(): TargetTestkit<T> {
    if (!activeKit) {
      throw new WebMcpTestkitError(
        'NO_ACTIVE_TEST',
        'Get the WebMCP kit inside a test or per-test hook after setupWebMcp(); concurrent tests are not supported by these hooks',
      )
    }

    return activeKit
  }

  return {
    beforeEach,
    afterEach,
    getWebMcp,
  }
}
