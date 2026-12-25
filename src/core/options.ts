import { WebMcpTestkitError } from './errors.js'
import type { CallToolOptions } from './types.js'

/**
 * Accepts an omitted signal or the abort listener API used by the kit.
 * @param signal - Optional cancellation signal, possibly from another realm.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for an incompatible signal.
 */
export function assertSignal(signal: AbortSignal | null | undefined) {
  // Signals may belong to another realm in a test runner.
  if (
    signal !== undefined
    && (typeof signal?.aborted !== 'boolean'
      || typeof signal.addEventListener !== 'function'
      || typeof signal.removeEventListener !== 'function')
  ) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'Expected an AbortSignal')
  }
}

/**
 * Observe cancellation independently of listeners on the caller's signal.
 * @param signal - Validated signal, possibly from another realm.
 * @returns A dependent signal, or the original for event-only signal shims.
 */
export function isolateSignal(signal?: AbortSignal) {
  if (!signal) {
    return undefined
  }

  try {
    return AbortSignal.any([signal])
  } catch {
    // Some test environments provide only the EventTarget API.
    return signal
  }
}

/**
 * Reads call options once and wraps access or signal errors as INVALID_OPTIONS.
 * @param options - Per-call overrides, potentially supplied through getters.
 * @param defaultTimeoutMs - Kit timeout in milliseconds.
 * @param lifetime - Optional document lifetime combined with the per-call signal.
 * @returns The checked signal and the timeout to validate before execution.
 * @throws WebMcpTestkitError with INVALID_OPTIONS if reading or checking the signal fails.
 */
export function readCallOptions(
  options: CallToolOptions,
  defaultTimeoutMs: number,
  lifetime?: AbortSignal,
) {
  try {
    const { signal, timeoutMs = defaultTimeoutMs } = options

    assertSignal(signal)

    return {
      signal:
        lifetime && signal
          ? AbortSignal.any([lifetime, signal])
          : (lifetime ?? isolateSignal(signal)),
      timeoutMs,
    }
  } catch (error) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'Invalid call options', {
      cause: error,
    })
  }
}

/**
 * Rejects fractional, non-positive and out-of-range call timeouts.
 * @param timeoutMs - Delay in milliseconds from 1 through 2,147,483,647.
 * @throws WebMcpTestkitError with INVALID_OPTIONS outside the integer range.
 */
export function assertTimeout(timeoutMs: number) {
  // Larger delays overflow the signed 32-bit timer range.
  if (
    !Number.isInteger(timeoutMs)
    || timeoutMs < 1
    || timeoutMs > 2_147_483_647
  ) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'timeoutMs must be a positive 32-bit integer',
    )
  }
}

/**
 * Detaches a registry or discovery listener during best-effort teardown.
 * @param signal - Registration or source lifetime.
 * @param listener - Handler previously installed on the signal.
 */
export function detachListener(
  signal: AbortSignal | undefined,
  listener: () => void,
) {
  try {
    signal?.removeEventListener('abort', listener)
  } catch {
    // A failed detach must not strand other registrations or pending calls.
  }
}
