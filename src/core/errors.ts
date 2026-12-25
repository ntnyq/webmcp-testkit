import type { TestkitErrorCode, ValidationIssue } from './types.js'

/**
 * Diagnostic error owned by testkit; not a native DOMException mapping.
 */
export class WebMcpTestkitError extends Error {
  /**
   * Stable identifier for assertions independent of the diagnostic message.
   */
  public readonly code: TestkitErrorCode
  /**
   * Copies of the reported validation issues.
   * @default []
   */
  public readonly issues: readonly ValidationIssue[]

  /**
   * Creates a diagnostic with an optional original cause and validation details.
   * @param code - Failure category exposed to callers.
   * @param message - Human-readable diagnostic.
   * @param options - Original cause and issues to snapshot.
   *
   * @example
   *
   * ```typescript
   * import { WebMcpTestkitError } from 'webmcp-testkit'
   *
   * const failure = new WebMcpTestkitError('INVALID_INPUT', 'Expected an object')
   *
   * console.log(failure.issues) // []
   * ```
   */
  public constructor(
    code: TestkitErrorCode,
    message: string,
    options: { cause?: unknown; issues?: readonly ValidationIssue[] } = {},
  ) {
    super(message, { cause: options.cause })
    this.name = 'WebMcpTestkitError'
    this.code = code
    this.issues = (options.issues ?? []).map(
      ({ path, keyword, message: issueMessage }) => ({
        path,
        keyword,
        message: issueMessage,
      }),
    )
  }
}
