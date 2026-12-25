import { WebMcpTestkitError } from './errors.js'
import type { CallToolOptions } from './types.js'

export function assertSignal(signal: AbortSignal | null | undefined) {
  // Signals may belong to another realm in a test runner.
  if (
    signal !== undefined &&
    (typeof signal?.aborted !== 'boolean' ||
      typeof signal.addEventListener !== 'function' ||
      typeof signal.removeEventListener !== 'function')
  ) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'Expected an AbortSignal')
  }
}

export function readCallOptions(
  options: CallToolOptions,
  defaultTimeoutMs: number,
) {
  try {
    const { signal, timeoutMs = defaultTimeoutMs } = options

    assertSignal(signal)

    return {
      signal,
      timeoutMs,
    }
  } catch (error) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'Invalid call options', {
      cause: error,
    })
  }
}
