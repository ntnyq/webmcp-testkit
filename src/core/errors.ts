import type { TestkitErrorCode, ValidationIssue } from './types.js'

/**
 * Diagnostic error owned by testkit; not a native DOMException mapping.
 */
export class WebMcpTestkitError extends Error {
  public readonly code: TestkitErrorCode
  public readonly issues: readonly ValidationIssue[]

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
