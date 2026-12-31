import type { WebMcpSnapshot, WebMcpTarget } from './targets/profiles.js'
import type {
  ModelContext,
  InlineToolManager,
  WithoutInlineOptions,
  DiscoveryContext,
  SourceToolManager,
  SplitToolManager,
} from './targets/types.js'

/**
 * Declared impact on state, with `unknown` for an unspecified effect.
 */
export type ToolEffect = 'unknown' | 'none' | 'modifies' | 'consequential'
/**
 * Declared trust level of tool output, independent of schema validity.
 */
export type ToolOutputTrust = 'unknown' | 'trusted' | 'untrusted'
/**
 * Intended audience of a tool, or `unknown` when unspecified.
 */
export type ToolAudience = 'unknown' | 'user' | 'developer'

/**
 * Optional hints describing tool behavior.
 */
export interface ToolAnnotations {
  /**
   * Describes the expected effect of invoking this tool.
   */
  effectHint?: ToolEffect
  /**
   * Indicates how much callers should trust returned content.
   */
  outputTrustHint?: ToolOutputTrust
  /**
   * Identifies the intended user or developer audience.
   */
  audienceHint?: ToolAudience
  /**
   * Legacy hint indicating that the tool only reads state.
   */
  readOnlyHint?: boolean
  /**
   * Indicates that the tool may return content from untrusted sources.
   */
  untrustedContentHint?: boolean
  /**
   * Indicates that execution may have significant side effects.
   */
  consequentialHint?: boolean
  /**
   * Marks a debugging tool on boolean-annotation targets.
   */
  debugging?: boolean
}

/**
 * Discoverable tool data without the execution callback.
 */
export interface ToolMetadata {
  /**
   * Case-sensitive registry key of 1–128 ASCII letters, digits, dots,
   * underscores or hyphens.
   */
  name: string
  /**
   * Supplied descriptions require non-whitespace text. Discovery uses an empty
   * string for registrations without natural language properties.
   */
  description: string
  /**
   * Optional display label independent of the registry key.
   */
  title?: string
  /**
   * JSON Schema for the input object. When omitted, validation uses
   * `{ type: 'object' }` and discovery omits this field.
   */
  inputSchema?: Record<string, unknown>
  /**
   * Optional JSON Schema for the parsed callback result.
   */
  outputSchema?: Record<string, unknown>
  /**
   * Behavior hints exposed during discovery without enforcing execution policy.
   */
  annotations?: ToolAnnotations
}

/**
 * Minimal application registration boundary; not a complete native ModelContext.
 */
export interface ToolDefinition extends ToolMetadata {
  /**
   * Runs after input validation. Honor the signal to stop work on cancellation.
   * @param input - Validated JSON copy of the caller's input.
   * @param options - Signal for this invocation only.
   * @returns A JSON-serializable value or a promise for one.
   *
   * @example
   *
   * ```typescript
   * import type { ToolDefinition } from 'webmcp-testkit'
   *
   * const echo: ToolDefinition = {
   *   name: 'echo',
   *   description: 'Return the input',
   *   execute: input => input,
   * }
   *
   * echo.execute({ id: 1 }, { signal: new AbortController().signal }) // { id: 1 }
   * ```
   */
  execute: (
    input: Record<string, unknown>,
    options: { signal: AbortSignal },
  ) => unknown
}

/**
 * Agent-facing WebMCP properties with both JSON schemas.
 */
export interface NaturalLanguageProperties extends Omit<ToolMetadata, 'name'> {
  /**
   * Required JSON Schema for the input object.
   */
  inputSchema: Record<string, unknown>
  /**
   * Required JSON Schema for the parsed result.
   */
  outputSchema: Record<string, unknown>
}

/**
 * Tool definition with discovery metadata grouped under naturalLanguageProperties.
 */
export interface ToolManagerTool {
  /**
   * Unique registration key subject to the same rules as ToolMetadata.name.
   */
  name: string
  /**
   * Description, schemas and optional hints exposed by listTools().
   */
  naturalLanguageProperties?: NaturalLanguageProperties | undefined
  /**
   * Receives the validated input and call signal as in ToolDefinition.execute.
   * @param input - Validated JSON copy of the caller’s input.
   * @param options - Cancellation signal for this invocation.
   * @returns A JSON-serializable result or a promise for one.
   *
   * @example
   *
   * ```typescript
   * import type { ToolManagerTool } from 'webmcp-testkit'
   *
   * const ping: ToolManagerTool = {
   *   name: 'ping',
   *   naturalLanguageProperties: {
   *     description: 'Check connectivity',
   *     inputSchema: { type: 'object' },
   *     outputSchema: { type: 'string' },
   *   },
   *   execute: () => 'pong',
   * }
   *
   * ping.execute({}, { signal: new AbortController().signal }) // 'pong'
   * ```
   */
  execute: ToolDefinition['execute']
}

/**
 * Controls the lifetime of a tool registration.
 */
export interface RegisterToolOptions {
  /**
   * Additional caller origins allowed to discover and execute this tool.
   * @default []
   */
  exposedToOrigins?: readonly string[]
  /**
   * Aborting removes this registration; calls already started continue.
   */
  signal?: AbortSignal
}

/**
 * Registration API exposed to application code.
 */
export interface RegistrarPort {
  /**
   * Registers a tool after checking its metadata and compiling its schema.
   * @param tool - Definition with a name unique within this kit.
   * @param options - Optional signal controlling the registration lifetime.
   * @returns A promise that rejects on failure without replacing an existing tool.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   *
   * await kit.registrar.registerTool({
   *   name: 'ping',
   *   description: 'Check connectivity',
   *   execute: () => 'pong',
   * })
   * console.log(kit.listTools()[0]?.name) // 'ping'
   * kit.dispose()
   * ```
   */
  registerTool: (
    tool: WithoutInlineOptions<ToolDefinition>,
    options?: RegisterToolOptions,
  ) => Promise<void>
}

/**
 * Shared registration surface for flat and agent-facing definitions.
 */
export interface ToolManagerPort {
  /**
   * Registers either a flat definition or one with nested discovery metadata.
   * @param tool - Definition with a unique name and an execution callback.
   * @param options - Registration signal and origin grants, supplied separately.
   * @returns A promise that resolves once the tool is discoverable.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   *
   * await kit.registrar.registerTool({
   *   name: 'ping',
   *   naturalLanguageProperties: {
   *     description: 'Check connectivity',
   *     inputSchema: { type: 'object' },
   *     outputSchema: { type: 'string' },
   *   },
   *   execute: () => 'pong',
   * })
   * console.log(kit.listTools()[0]?.name) // 'ping'
   * kit.dispose()
   * ```
   */
  registerTool: (
    tool: WithoutInlineOptions<ToolDefinition | ToolManagerTool>,
    options?: RegisterToolOptions,
  ) => Promise<void>
}

/**
 * One schema violation reported for a tool input or output.
 */
export interface ValidationIssue {
  /**
   * JSON Pointer locating the invalid value, or an empty string for its root.
   */
  path: string
  /**
   * Schema keyword that failed, such as `required` or `type`.
   */
  keyword: string
  /**
   * Human-readable explanation supplied by the validator.
   */
  message: string
}

/**
 * Compiles JSON schemas into synchronous validators.
 */
export interface SchemaValidator {
  /**
   * Compiles synchronously. Throw for unsupported schemas; the returned function
   * must validate without mutating the value and return an empty array on success.
   * @param schema - Private schema copy or the default object schema.
   * @returns A synchronous validator that reports all detected issues.
   *
   * @example
   *
   * ```typescript
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const validate = createAjvValidator().compile({ type: 'object' })
   *
   * validate({}) // []
   * ```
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
  | 'INVALID_OUTPUT'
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
   * Call timeout in milliseconds, an integer from 1 to 2,147,483,647.
   * @default The kit's configured timeout.
   */
  timeoutMs?: number
}

/**
 * Testkit result: serialized is JSON text; value is parsed exactly once.
 */
export interface ToolCallResult {
  /**
   * JSON text produced from the resolved callback result.
   */
  serialized: string
  /**
   * Value parsed from serialized, including a string for a JSON string result.
   */
  value: unknown
}

/**
 * Diagnostic snapshot of a call in invocation order.
 */
export interface ToolCallRecord {
  /**
   * One-based invocation number within this kit, including failed calls.
   */
  id: number
  /**
   * Requested name, even if lookup failed.
   */
  toolName: string
  /**
   * Invocation state at the time the history was copied.
   */
  status: 'pending' | 'succeeded' | 'failed'
  /**
   * Failure category present only for failed calls.
   */
  errorCode?: TestkitErrorCode
  /**
   * JSON input before validation and callback mutations.
   * Present only when captureInput is enabled and serialization succeeds.
   */
  input?: unknown
  /**
   * Parsed successful result.
   * Present only when captureOutput is enabled and the call succeeds.
   */
  output?: unknown
  /**
   * Unix timestamp in milliseconds. Recorded at invocation with captureTiming.
   */
  startedAt?: number
  /**
   * Elapsed milliseconds for a settled call. Requires captureTiming.
   */
  durationMs?: number
}

/**
 * All capture flags default to false.
 */
export interface ToolHistoryOptions {
  /**
   * Save a separate JSON copy of the input before validation.
   * @default false
   */
  captureInput?: boolean
  /**
   * Save the parsed result of each successful call.
   * @default false
   */
  captureOutput?: boolean
  /**
   * Record the start time and elapsed milliseconds, including failed calls.
   * @default false
   */
  captureTiming?: boolean
  /**
   * Keep the latest N invocations. Defaults to unlimited.
   * Supply a positive safe integer. Eviction leaves pending calls active.
   * @default Number.MAX_SAFE_INTEGER
   */
  maxEntries?: number
}

/**
 * Fixed callback behavior with the same metadata as a flat tool.
 * Supply exactly one of `result` or `error`. The callback returns the result
 * or throws the supplied error after the optional delay.
 * @property delayMs - Integer delay from 0 to 2,147,483,647 ms. Defaults to 0.
 */
export type MockToolOptions = ToolMetadata & { delayMs?: number } & (
    | { result: unknown; error?: never }
    | { error: unknown; result?: never }
  )

/**
 * Validation, history and timeout settings for an isolated testkit.
 */
export interface WebMcpTestkitOptions {
  /**
   * Protocol snapshot or locally resolved alias.
   * @default 'latest'
   */
  target?: WebMcpTarget
  /**
   * Simulated document origin for cross-kit discovery. Omit for local use.
   */
  origin?: string
  /**
   * Optional data capture and retention limits for getCalls().
   * @default {}
   */
  history?: ToolHistoryOptions
  /**
   * Required explicitly so core callers cannot accidentally skip validation.
   */
  validator: SchemaValidator
  /**
   * Check parsed results against declared output schemas. Disabling this
   * check still compiles the schemas at registration.
   * @default true
   */
  validateOutput?: boolean
  /**
   * Default call and discovery wait timeout, also the limit for each readiness
   * hold. Must be an integer from 1 to 2,147,483,647 milliseconds.
   * @default 1000
   */
  timeoutMs?: number
}

/**
 * Test runner setup defaults to strict Ajv validation and a 1,000 ms call timeout.
 * @template T - Protocol selected by the runner setup.
 */
export type WebMcpSetupOptions<T extends WebMcpTarget = WebMcpTarget> = Partial<
  Omit<WebMcpTestkitOptions, 'target'>
> & {
  /**
   * Snapshot or alias that determines the test's protocol receivers.
   * @default 'latest'
   */
  target?: T
}

/**
 * Provider, origin grants and lifetime of one tool observer.
 */
export interface ToolSourceOptions {
  /**
   * Provider document. Both kits need origins for remote discovery.
   * @default The current kit.
   */
  target?: WebMcpTestkit
  /**
   * Additional provider origins accepted by this source.
   * @default []
   */
  fromOrigins?: readonly string[]
  /**
   * Stops discovery and empties this source permanently on abort.
   */
  signal?: AbortSignal
}

/**
 * Cancellation and timeout settings for one discovery wait.
 */
export interface WaitForToolsOptions {
  /**
   * Cancels only this wait.
   */
  signal?: AbortSignal
  /**
   * Maximum wait in milliseconds, an integer from 1 to 2,147,483,647.
   * @default The kit's configured timeout.
   */
  timeoutMs?: number
}

/**
 * A detached metadata snapshot bound to a single registration.
 */
export interface Tool extends Readonly<ToolMetadata> {
  /**
   * Runs the captured registration through the kit's validation and history.
   * @param input - JSON object to send, defaulting to an empty object.
   * @param options - Cancellation and timeout for this invocation.
   * @returns The parsed result. Stale handles reject with TOOL_NOT_FOUND.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   * await kit.registrar.registerTool({ name: 'ping', description: 'Ping', execute: () => 'pong' })
   * const tool = await kit.waitForTool('ping')
   * await tool.execute() // 'pong'
   * kit.dispose()
   * ```
   */
  execute: (input?: unknown, options?: CallToolOptions) => Promise<unknown>
}

/**
 * Local EventTarget that publishes sorted tool snapshots on change.
 */
export interface ToolSource<Handle = Tool> extends EventTarget {
  /**
   * Frozen array, initially empty. Updates arrive in microtasks.
   */
  readonly tools: readonly Handle[]
  /**
   * Receives the same change events as addEventListener('change', listener).
   * @default null
   */
  onchange: ((this: ToolSource<Handle>, event: Event) => void) | null
}

/**
 * Registration surface with support for asynchronous tool initialization.
 */
export interface ToolManager extends ToolManagerPort {
  /**
   * Defers readiness until settlement or the kit timeout. Holds are independent.
   * @param promise - Initialization to observe, including rejection.
   * @throws WebMcpTestkitError with DISPOSED after teardown.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   * kit.registrar.waitForToolsUntil(Promise.resolve())
   * await kit.waitForToolsReady() // No outstanding initialization
   * kit.dispose()
   * ```
   */
  waitForToolsUntil: (promise: PromiseLike<unknown>) => void
}

/**
 * Local observation and event-driven waits shared by all runner fixtures.
 */
export interface ToolDiscovery extends Pick<ToolManager, 'waitForToolsUntil'> {
  /**
   * Observes local tools or tools shared by a provider document.
   * Cross-origin discovery requires both fromOrigins and exposedToOrigins.
   * @param options - Provider, accepted origins and observation lifetime.
   * @returns An initially empty source with a change event for each new snapshot.
   * @throws WebMcpTestkitError for invalid origins, an invalid signal or a disposed kit.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   * const source = kit.createToolSource()
   * source.onchange = () => console.log(source.tools.length)
   * await kit.registrar.registerTool({ name: 'ping', description: 'Ping', execute: () => 'pong' }) // Logs 1
   * kit.dispose()
   * ```
   */
  createToolSource: (options?: ToolSourceOptions) => ToolSource
  /**
   * Waits for an exact name, including an existing registration.
   * @param name - Case-sensitive tool name.
   * @param options - Timeout and cancellation for this wait.
   * @returns A handle bound to the matching registration.
   * @throws WebMcpTestkitError on invalid options, abort, timeout or disposal.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   * await kit.registrar.registerTool({ name: 'ping', description: 'Ping', execute: () => 'pong' })
   * const tool = await kit.waitForTool('ping')
   * tool.name // 'ping'
   * kit.dispose()
   * ```
   */
  waitForTool: (name: string, options?: WaitForToolsOptions) => Promise<Tool>
  /**
   * Waits until a name is absent, resolving immediately if already absent.
   * @param name - Case-sensitive tool name.
   * @param options - Timeout and cancellation for this wait.
   * @returns A promise that resolves when the name is absent.
   * @throws WebMcpTestkitError on invalid options, abort, timeout or disposal.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   * await kit.waitForToolRemoval('ping') // Already absent
   * kit.dispose()
   * ```
   */
  waitForToolRemoval: (
    name: string,
    options?: WaitForToolsOptions,
  ) => Promise<void>
  /**
   * Waits for all outstanding initialization holds to release.
   * @param options - Timeout and cancellation for this wait.
   * @returns A promise that resolves when the kit is ready.
   * @throws WebMcpTestkitError on invalid options, abort, timeout or disposal.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   * kit.waitForToolsUntil(Promise.resolve())
   * await kit.waitForToolsReady() // All holds released
   * kit.dispose()
   * ```
   */
  waitForToolsReady: (options?: WaitForToolsOptions) => Promise<void>
}

/**
 * Isolated tool registry, executor and call history.
 */
export interface WebMcpTestkit extends ToolDiscovery {
  /**
   * Registration API to inject into the application under test.
   */
  registrar: ToolManager
  /**
   * Dated snapshot after resolving aliases.
   */
  readonly target: WebMcpSnapshot
  /**
   * Window registration receiver on manager targets.
   */
  toolManager?: InlineToolManager | SourceToolManager | SplitToolManager
  /**
   * Document discovery receiver on targets before ToolSource.
   */
  modelContext?: ModelContext | DiscoveryContext
  /**
   * Lists current registrations without exposing callbacks.
   * @returns Detached metadata sorted by tool name.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   *
   * kit.listTools() // []
   * kit.dispose()
   * ```
   */
  listTools: () => readonly ToolMetadata[]
  /**
   * Captures the current registrations in a detached JSON manifest.
   * @returns A version 1 snapshot with tools sorted by name.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   * kit.exportManifest() // { version: 1, tools: [] }
   * kit.dispose()
   * ```
   */
  exportManifest: () => ToolManifest
  /**
   * Validates and executes a tool across JSON input and output boundaries.
   * @param name - Exact registered tool name.
   * @param input - Value that must serialize to an object. Defaults to `{}`.
   * @param options - Cancellation signal and timeout for this call only.
   * @returns The serialized callback result and its parsed value.
   * @throws WebMcpTestkitError on lookup, validation, execution, serialization,
   *   cancellation, timeout, invalid options or disposal.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   *
   * await kit.registrar.registerTool({
   *   name: 'ping',
   *   description: 'Check connectivity',
   *   execute: () => 'pong',
   * })
   * const result = await kit.callTool('ping')
   *
   * console.log(result.value) // 'pong'
   * kit.dispose()
   * ```
   */
  callTool: (
    name: string,
    input?: unknown,
    options?: CallToolOptions,
  ) => Promise<ToolCallResult>
  /**
   * Reads the retained history, including after disposal.
   * @returns Independent copies in invocation order, including pending calls.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   *
   * await kit.registrar.registerTool({
   *   name: 'ping',
   *   description: 'Check connectivity',
   *   execute: () => 'pong',
   * })
   * await kit.callTool('ping')
   * console.log(kit.getCalls()[0]?.status) // 'succeeded'
   * kit.dispose()
   * ```
   */
  getCalls: () => readonly ToolCallRecord[]
  /**
   * Checks all active calls, including those evicted from history.
   * @throws WebMcpTestkitError with PENDING_CALLS while any call is pending.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   *
   * await kit.registrar.registerTool({
   *   name: 'ping',
   *   description: 'Check connectivity',
   *   execute: () => 'pong',
   * })
   * await kit.callTool('ping')
   * kit.assertIdle() // All calls have settled.
   * kit.dispose()
   * ```
   */
  assertIdle: () => void
  /**
   * Stops observation, rejects waits, unregisters tools and cancels pending calls.
   * Idempotent; await cancelled promises before asserting that the kit is idle.
   *
   * @example
   *
   * ```typescript
   * import { createWebMcpTestkit } from 'webmcp-testkit'
   * import { createAjvValidator } from 'webmcp-testkit/ajv'
   *
   * const kit = createWebMcpTestkit({ validator: createAjvValidator() })
   *
   * await kit.registrar.registerTool({
   *   name: 'ping',
   *   description: 'Check connectivity',
   *   execute: () => 'pong',
   * })
   * kit.dispose()
   * kit.listTools() // []
   * ```
   */
  dispose: () => void
}

/**
 * Portable contract snapshot in registry name order.
 */
export interface ToolManifest {
  /**
   * Format version independent of the package version.
   */
  version: 1
  /**
   * Detached metadata without callbacks or invocation history.
   */
  tools: readonly ToolMetadata[]
}

/**
 * One difference relative to a named tool.
 */
export interface ToolManifestChange {
  /**
   * Case-sensitive registration name.
   */
  tool: string
  /**
   * JSON Pointer relative to the tool, empty for a whole registration.
   */
  path: string
  /**
   * Operation on the value at this path.
   */
  kind: 'added' | 'removed' | 'changed'
  /**
   * Previous JSON value, undefined for additions.
   */
  before: unknown
  /**
   * Current JSON value, undefined for removals.
   */
  after: unknown
}

/**
 * Compatibility findings for callers of the previous contract.
 */
export interface ToolManifestDiff {
  /**
   * Changes that can invalidate existing calls or result assumptions.
   */
  breaking: ToolManifestChange[]
  /**
   * Additions, compatible changes and descriptive edits.
   */
  nonBreaking: ToolManifestChange[]
  /**
   * Hint changes and constraints requiring manual review.
   */
  warnings: ToolManifestChange[]
}
