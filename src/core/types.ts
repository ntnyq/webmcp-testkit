/**
 * Optional hints describing tool behavior.
 */
export interface ToolAnnotations {
  readOnlyHint?: boolean
  untrustedContentHint?: boolean
  consequentialHint?: boolean
}

/**
 * Discoverable tool data without the execution callback.
 */
export interface ToolMetadata {
  name: string
  description: string
  title?: string
  inputSchema?: Record<string, unknown>
  annotations?: ToolAnnotations
}

/**
 * Minimal application registration boundary; not a complete native ModelContext.
 */
export interface ToolDefinition extends ToolMetadata {
  execute: (
    input: Record<string, unknown>,
    options: { signal: AbortSignal },
  ) => unknown
}

/**
 * Controls the lifetime of a tool registration.
 */
export interface RegisterToolOptions {
  /**
   * Aborting removes this registration; calls already started continue.
   */
  signal?: AbortSignal
}

/**
 * Registration API exposed to application code.
 */
export interface RegistrarPort {
  registerTool: (
    tool: ToolDefinition,
    options?: RegisterToolOptions,
  ) => Promise<void>
}

/**
 * One schema violation reported for a tool input.
 */
export interface ValidationIssue {
  /**
   * JSON Pointer locating the invalid input, or an empty string for its root.
   */
  path: string
  keyword: string
  message: string
}

/**
 * Compiles JSON schemas into synchronous input validators.
 */
export interface SchemaValidator {
  /**
   * Compiles synchronously. Throw for unsupported schemas; the returned function
   * must validate without mutating input and return an empty array on success.
   */
  compile: (
    schema: Record<string, unknown>,
  ) => (input: unknown) => readonly ValidationIssue[]
}

/**
 * Stable identifiers for testkit failures.
 */
export type TestkitErrorCode =
  | 'INVALID_TOOL'
  | 'DUPLICATE_TOOL'
  | 'INVALID_SCHEMA'
  | 'TOOL_NOT_FOUND'
  | 'INVALID_INPUT'
  | 'EXECUTION_FAILED'
  | 'SERIALIZATION_ERROR'
  | 'ABORTED'
  | 'TIMED_OUT'
  | 'DISPOSED'
  | 'PENDING_CALLS'
  | 'INVALID_OPTIONS'
  | 'NO_ACTIVE_TEST'
  | 'OVERLAPPING_TESTS'

/**
 * Cancellation and timeout settings for one invocation.
 */
export interface CallToolOptions {
  /**
   * Cancels this call and aborts the signal passed to its execute callback.
   */
  signal?: AbortSignal
  /**
   * Positive integer from 1 to 2,147,483,647; overrides the kit's call timeout.
   */
  timeoutMs?: number
}

/**
 * Testkit result: serialized is JSON text; value is parsed exactly once.
 */
export interface ToolCallResult {
  serialized: string
  value: unknown
}

/**
 * Diagnostic snapshot of a call in invocation order.
 */
export interface ToolCallRecord {
  id: number
  toolName: string
  status: 'pending' | 'succeeded' | 'failed'
  errorCode?: TestkitErrorCode
}

/**
 * Validation and timeout settings for an isolated testkit.
 */
export interface WebMcpTestkitOptions {
  /**
   * Required explicitly so core callers cannot accidentally skip validation.
   */
  validator: SchemaValidator
  /**
   * Default call timeout, in milliseconds. Defaults to 1,000.
   */
  timeoutMs?: number
}

/**
 * Test runner setup defaults to strict Ajv validation and a 1,000 ms call timeout.
 */
export type WebMcpSetupOptions = Partial<WebMcpTestkitOptions>

/**
 * Isolated tool registry, executor and call history.
 */
export interface WebMcpTestkit {
  registrar: RegistrarPort
  /**
   * Returns defensive metadata copies sorted by tool name, without callbacks.
   */
  listTools: () => readonly ToolMetadata[]
  /**
   * Validates and executes a tool across JSON input and output boundaries.
   */
  callTool: (
    name: string,
    input?: unknown,
    options?: CallToolOptions,
  ) => Promise<ToolCallResult>
  /**
   * Returns diagnostic copies in invocation order, retained after disposal.
   */
  getCalls: () => readonly ToolCallRecord[]
  /**
   * Throws PENDING_CALLS when any invocation is still awaiting a result.
   */
  assertIdle: () => void
  /**
   * Unregisters tools, cancels pending calls and permanently closes this kit.
   * Idempotent; await cancelled promises before asserting that the kit is idle.
   */
  dispose: () => void
}
