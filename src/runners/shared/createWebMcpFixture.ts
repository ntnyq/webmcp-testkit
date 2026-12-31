import type { WebMcpTarget } from '../../core/targets/profiles.js'
import type { TargetTestkit } from '../../core/targets/types.js'
import type { WebMcpSetupOptions } from '../../core/types.js'
import { createRunnerTestkit } from './createRunnerTestkit.js'

/**
 * Fixtures added to the host runner's test context.
 * @template T - Protocol selected by the fixture.
 */
export interface WebMcpFixtures<T extends WebMcpTarget = 'latest'> {
  /**
   * Kit scoped to the test requesting this fixture.
   */
  webmcp: TargetTestkit<T>
}

/**
 * Binds a kit to the test lifetime and disposes it on abort.
 * @template T - Protocol selected by the fixture.
 * @param signal - Cancellation signal from the host test context.
 * @param defaults - Validation, history and timeout settings for this kit.
 * @returns The kit and a cleanup hook that checks pending calls before disposal.
 * @throws WebMcpTestkitError for invalid testkit options.
 */
export function createTestScope<T extends WebMcpTarget>(
  signal: AbortSignal,
  defaults: WebMcpSetupOptions<T>,
) {
  const webmcp = createRunnerTestkit(defaults)
  const onAbort = () => webmcp.dispose()

  if (signal.aborted) {
    onAbort()
  } else {
    signal.addEventListener('abort', onAbort, { once: true })
  }

  /**
   * Detaches the test signal and disposes the kit even if the idle check fails.
   * @throws WebMcpTestkitError with PENDING_CALLS for unfinished invocations.
   */
  function cleanup() {
    signal.removeEventListener('abort', onAbort)

    try {
      webmcp.assertIdle()
    } finally {
      webmcp.dispose()
    }
  }

  return {
    webmcp,
    cleanup,
  }
}

/**
 * Captures setup options for a runner that supports test fixtures.
 * @template T - Protocol snapshot or alias inferred from the setup options.
 * @param options - Validation, history and timeout overrides shared across tests.
 * @returns A fixture that releases each kit even if the test throws.
 */
export function createWebMcpFixture<T extends WebMcpTarget>(
  options: WebMcpSetupOptions<T>,
) {
  const defaults = { ...options }

  /**
   * Runs one test with an isolated kit.
   * @param context - Runner context containing the test abort signal.
   * @param use - Runs the test with the fixture.
   * @returns A promise that settles after fixture cleanup.
   */
  return async function webmcpFixture(
    { signal }: { signal: AbortSignal },
    use: (kit: TargetTestkit<T>) => Promise<void>,
  ) {
    const { webmcp, cleanup } = createTestScope(signal, defaults)

    try {
      await use(webmcp)
    } finally {
      cleanup()
    }
  }
}
