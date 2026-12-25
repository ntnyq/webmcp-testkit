import { WebMcpTestkitError } from './errors.js'
import type { MockToolOptions, ToolDefinition } from './types.js'

/**
 * Waits for the mock delay and clears the timer on cancellation.
 * @param delayMs - Positive delay in milliseconds.
 * @param signal - Active call signal checked by the caller before waiting.
 * @returns A promise that rejects with the abort reason when it is an Error.
 */
function waitForMockDelay(delayMs: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    /**
     * Clears the delay timer and rejects with the abort error when available.
     */
    function cancel() {
      clearTimeout(timer)
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new Error('Mock cancelled'),
      )
    }

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, delayMs)

    signal.addEventListener('abort', cancel, { once: true })
  })
}

/**
 * Creates a registerable tool with a fixed result or failure and optional latency.
 * @param options - Tool metadata, exactly one of result or error, and delayMs.
 * @returns A flat definition subject to the usual registration and call checks.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for an invalid delay or outcome.
 *
 * @example
 *
 * ```typescript
 * import { createMockTool } from 'webmcp-testkit'
 *
 * const ping = createMockTool({
 *   name: 'ping',
 *   description: 'Check connectivity',
 *   result: 'pong',
 * })
 *
 * await ping.execute({}, { signal: new AbortController().signal }) // 'pong'
 * ```
 */
export function createMockTool(options: MockToolOptions): ToolDefinition {
  const { delayMs = 0, result, error, ...metadata } = options
  // A supplied value can be undefined, so test property presence.
  const fails = 'error' in options
  const succeeds = 'result' in options

  // Zero skips the timer. Positive delays must fit a signed 32-bit timer.
  if (
    fails === succeeds
    || !Number.isInteger(delayMs)
    || delayMs < 0
    || delayMs > 2_147_483_647
  ) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'Provide exactly one of result or error and an integer delayMs from 0 to 2147483647',
    )
  }

  return {
    ...metadata,
    /**
     * Applies the configured delay before producing the fixed outcome.
     * @param _input - Ignored by this fixed-response mock.
     * @param options - Signal for this invocation.
     * @returns The configured result unless cancelled or configured to fail.
     */
    async execute(_input, { signal }) {
      signal.throwIfAborted()

      if (delayMs > 0) {
        await waitForMockDelay(delayMs, signal)
        signal.throwIfAborted()
      }

      if (fails) {
        throw error
      }

      return result
    },
  }
}
