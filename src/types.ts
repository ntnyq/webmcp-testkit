export interface ToolAnnotations {
  readOnlyHint?: boolean
  untrustedContentHint?: boolean
  consequentialHint?: boolean
}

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
  ) => unknown | Promise<unknown>
}

export interface RegisterToolOptions {
  /**
   * Aborting removes this registration; calls already started continue.
   */
  signal?: AbortSignal
}

export interface RegistrarPort {
  registerTool: (
    tool: ToolDefinition,
    options?: RegisterToolOptions,
  ) => Promise<void>
}

export interface ValidationIssue {
  /**
   * JSON Pointer locating the invalid input, or an empty string for its root.
   */
  path: string
  keyword: string
  message: string
}

export interface SchemaValidator {
  /**
   * Compiles synchronously. Throw for unsupported schemas; the returned function
   * must validate without mutating input and return an empty array on success.
   */
  compile: (
    schema: Record<string, unknown>,
  ) => (input: unknown) => readonly ValidationIssue[]
}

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

export interface ToolCallRecord {
  id: number
  toolName: string
  status: 'pending' | 'succeeded' | 'failed'
  errorCode?: TestkitErrorCode
}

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
