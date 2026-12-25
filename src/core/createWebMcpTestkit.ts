import { createToolRegistry } from './createToolRegistry.js'
import type { Registration } from './createToolRegistry.js'
import { createDiscovery } from './discovery.js'
import { createDocumentToolSource, documentByKit } from './documents.js'
import { WebMcpTestkitError } from './errors.js'
import { createHistory } from './history.js'
import { isRecord, serializeJson } from './json.js'
import { createManifest } from './manifest.js'
import { assertTimeout, readCallOptions } from './options.js'
import { parseOrigin } from './origins.js'
import type {
  Tool,
  ToolCallRecord,
  ToolMetadata,
  WebMcpTestkit,
  WebMcpTestkitOptions,
} from './types.js'

/**
 * Call timeout in milliseconds when neither the kit nor the call overrides it.
 */
const DEFAULT_TIMEOUT_MS = 1000

/**
 * Checks the compiler and resolves the timeout and output validation defaults.
 * @param options - Kit settings before runtime validation.
 * @returns The compiler, canonical origin, default timeout and output validation flag.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for invalid settings.
 */
function readTestkitDefaults(
  options: Partial<WebMcpTestkitOptions> | undefined,
) {
  if (typeof options?.validator?.compile !== 'function') {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'A SchemaValidator with a compile method is required',
    )
  }

  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  assertTimeout(defaultTimeoutMs)

  const { origin, validateOutput = true } = options

  if (typeof validateOutput !== 'boolean') {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'validateOutput must be a boolean',
    )
  }

  return {
    validator: options.validator,
    origin: origin === undefined ? undefined : parseOrigin(origin),
    defaultTimeoutMs,
    validateOutput,
  }
}

/**
 * Reports schema violations only if validation did not cancel the call.
 * @param registration - Captured tool and compiled checks.
 * @param value - JSON input snapshot or parsed result.
 * @param signal - Call signal checked after the validator returns.
 * @param kind - Selects INVALID_INPUT or INVALID_OUTPUT for reported issues.
 * @throws TypeError if validation does not synchronously return an array.
 * @throws WebMcpTestkitError for reported issues or call cancellation.
 */
function validateToolValue(
  registration: Registration,
  value: unknown,
  signal: AbortSignal,
  kind: 'input' | 'output',
) {
  const validate =
    kind === 'input' ? registration.validateInput : registration.validateOutput

  if (!validate) {
    return
  }

  const issues = validate(value)

  if (!Array.isArray(issues)) {
    // Observe rejected promises from accidentally asynchronous validators.
    Promise.resolve(issues).catch(() => undefined)

    throw new TypeError(
      'Validation must synchronously return an array of issues',
    )
  }

  signal.throwIfAborted()

  if (issues.length > 0) {
    throw new WebMcpTestkitError(
      kind === 'input' ? 'INVALID_INPUT' : 'INVALID_OUTPUT',
      `Invalid ${kind} for ${registration.metadata.name}`,
      {
        issues,
      },
    )
  }
}

/**
 * Validates the input snapshot and checks the parsed result when enabled.
 * @param registration - Entry captured before the call started.
 * @param input - JSON copy prepared after cancellation handlers are attached.
 * @param signal - Call signal checked before execution and around serialization.
 * @returns JSON text and the value parsed from that same text.
 * @throws WebMcpTestkitError on cancellation, invalid data or callback failure.
 */
async function executeTool(
  registration: Registration,
  input: Promise<unknown>,
  signal: AbortSignal,
) {
  const { name } = registration.metadata
  const clonedInput = await input

  signal.throwIfAborted()

  if (!isRecord(clonedInput)) {
    throw new WebMcpTestkitError(
      'INVALID_INPUT',
      'Tool input must serialize to an object',
    )
  }

  const { execute } = registration

  validateToolValue(registration, clonedInput, signal, 'input')

  let output: unknown

  try {
    output = await execute(clonedInput, {
      signal,
    })
  } catch (error) {
    throw new WebMcpTestkitError(
      'EXECUTION_FAILED',
      `Tool callback failed: ${name}`,
      { cause: error },
    )
  }

  signal.throwIfAborted()
  const serialized = serializeJson(output)

  signal.throwIfAborted()
  const value: unknown = JSON.parse(serialized)

  validateToolValue(registration, value, signal, 'output')

  return {
    serialized,
    value,
  }
}

/**
 * Runs cleanup on settlement, preserving the original rejection if both fail.
 * @param outcome - First result from execution or cancellation.
 * @param cleanup - Releases the timer and caller abort listener.
 * @returns The fulfilled value if cleanup succeeds.
 * @throws The original rejection or a cleanup error after successful execution.
 */
async function withCleanup<T>(outcome: Promise<T>, cleanup: () => void) {
  let result: T

  try {
    result = await outcome
  } catch (error) {
    try {
      cleanup()
    } catch {
      // Preserve the original failure when cleanup also fails.
    }

    throw error
  }

  cleanup()

  return result
}

/**
 * Prepares cancellation before input serialization can reenter the kit.
 * @param name - Tool name for timeout and cancellation diagnostics.
 * @param signal - Caller signal, independent of the registration lifetime.
 * @param timeoutMs - Maximum wait in milliseconds.
 * @returns A cancellation callback and a start function for one invocation.
 */
function createCall(
  name: string,
  signal: AbortSignal | undefined,
  timeoutMs: number,
) {
  const controller = new AbortController()
  let timeout: ReturnType<typeof setTimeout> | undefined
  const cancellation = Promise.withResolvers<never>()
  const cancel = (reason: WebMcpTestkitError) => {
    if (controller.signal.aborted) {
      return
    }

    // Cancellation wins even when the callback rejects from its abort listener.
    cancellation.reject(reason)
    controller.abort(reason)
  }

  /**
   * Releases the call timer and detaches the caller’s abort listener.
   */
  function cleanup() {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onCallerAbort)
  }

  const onCallerAbort = () =>
    cancel(
      new WebMcpTestkitError('ABORTED', `Call aborted: ${name}`, {
        cause: signal?.reason,
      }),
    )

  return {
    cancel,
    /**
     * Starts execution after installing cancellation handlers.
     * @param registration - Entry captured for this call.
     * @param prepare - Synchronously snapshots input and updates history.
     * @returns The first outcome of execution or cancellation after cleanup.
     */
    start(registration: Registration, prepare: () => unknown) {
      // Attach rejection handlers before user-controlled serialization runs.
      // Copy input synchronously so later caller mutations cannot change it.
      const preparedInput = Promise.withResolvers<unknown>()
      const execution = executeTool(
        registration,
        preparedInput.promise,
        controller.signal,
      )
      const outcome = Promise.race([cancellation.promise, execution])

      try {
        signal?.addEventListener('abort', onCallerAbort, { once: true })

        if (signal?.aborted === true) {
          onCallerAbort()
        }

        timeout = setTimeout(
          () =>
            cancel(
              new WebMcpTestkitError('TIMED_OUT', `Call timed out: ${name}`),
            ),
          timeoutMs,
        )
        preparedInput.resolve(prepare())
      } catch (error) {
        preparedInput.reject(error)
      }

      return withCleanup(outcome, cleanup)
    },
  }
}

/**
 * State shared by all calls on one kit.
 */
interface CallContext {
  /**
   * Throws before recording a call on a disposed kit.
   */
  assertOpen: () => void
  /**
   * Source of the registration captured for each invocation.
   */
  registry: ReturnType<typeof createToolRegistry>
  /**
   * Kit timeout in milliseconds used when a call omits its override.
   */
  defaultTimeoutMs: number
  /**
   * Cancellation callbacks keyed by record identity until settlement.
   */
  pending: Map<ToolCallRecord, (reason: WebMcpTestkitError) => void>
  /**
   * Invocation history updated in place as calls settle.
   */
  history: ReturnType<typeof createHistory>
}

/**
 * Creates the callTool implementation that records outcomes and tracks pending calls.
 * An optional metadata identity restricts execution to one discovered registration.
 * @param context - Registry, timeout, history and pending calls for one kit.
 * @param expected - Metadata identity that a discovered handle must still match.
 * @param callerLifetime - Cancels remote calls when their caller is disposed.
 * @returns A caller that records failures as well as successful results.
 */
function createToolCaller(
  { assertOpen, registry, defaultTimeoutMs, pending, history }: CallContext,
  expected?: ToolMetadata,
  callerLifetime?: AbortSignal,
): WebMcpTestkit['callTool'] {
  return async function callTool(name, input = {}, callOptions = {}) {
    assertOpen()
    const entry = history.start(name)
    const { record } = entry

    try {
      const { signal, timeoutMs } = readCallOptions(
        callOptions,
        defaultTimeoutMs,
        callerLifetime,
      )

      assertTimeout(timeoutMs)
      assertOpen()

      if (signal?.aborted === true) {
        throw new WebMcpTestkitError('ABORTED', `Call aborted: ${name}`, {
          cause: signal.reason,
        })
      }

      const registration = registry.findRegistration(name, expected)

      if (!registration) {
        throw new WebMcpTestkitError(
          'TOOL_NOT_FOUND',
          `Tool not found: ${name}`,
        )
      }

      const call = createCall(name, signal, timeoutMs)

      pending.set(record, call.cancel)
      const result = await call.start(registration, () =>
        entry.prepareInput(input),
      )

      entry.succeed(result.serialized)

      return result
    } catch (error) {
      const failure =
        error instanceof WebMcpTestkitError
          ? error
          : new WebMcpTestkitError('EXECUTION_FAILED', `Call failed: ${name}`, {
              cause: error,
            })

      record.status = 'failed'
      record.errorCode = failure.code

      throw failure
    } finally {
      pending.delete(record)

      entry.finish()
    }
  }
}

/**
 * Binds execution to the original metadata identity. The lookup happens
 * after reading call options, which may synchronously replace a tool.
 * @param context - Shared executor and history for this kit.
 * @param metadata - Private snapshot identifying the registration.
 * @returns A detached handle that exposes only the parsed result.
 */
function createToolHandle(context: CallContext, metadata: ToolMetadata): Tool {
  const invoke = createToolCaller(context, metadata)

  return Object.freeze({
    ...structuredClone(metadata),
    async execute(input, options) {
      return (await invoke(metadata.name, input, options)).value
    },
  } satisfies Tool)
}

/**
 * Reports pending executions even when their history entries were evicted.
 * @param pending - Outstanding calls indexed by record identity.
 * @throws WebMcpTestkitError with PENDING_CALLS and the active call IDs.
 */
function assertIdle(pending: CallContext['pending']) {
  if (pending.size > 0) {
    const names = [...pending.keys()].map(
      record => `${record.toolName} (#${record.id})`,
    )

    throw new WebMcpTestkitError(
      'PENDING_CALLS',
      `${pending.size} tool call(s) still pending: ${names.join(', ')}`,
    )
  }
}

/**
 * Creates an isolated registry and executor without importing a test runner.
 * @param options - Schema compiler, output checks, history and call timeout.
 * @returns A testkit whose resources are released by dispose.
 * @throws WebMcpTestkitError with INVALID_OPTIONS for invalid kit or history settings.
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
export function createWebMcpTestkit(
  options: WebMcpTestkitOptions,
): WebMcpTestkit {
  const { validator, origin, defaultTimeoutMs, validateOutput } =
    readTestkitDefaults(options)
  const pending = new Map<
    ToolCallRecord,
    (reason: WebMcpTestkitError) => void
  >()
  const history = createHistory(options.history)
  const lifetime = new AbortController()
  const assertOpen = () => lifetime.signal.throwIfAborted()

  const registry = createToolRegistry(validator, assertOpen, validateOutput)
  const context = { assertOpen, registry, defaultTimeoutMs, pending, history }

  const { dispose: stopDiscovery, ...discovery } = createDiscovery(
    registry,
    metadata => createToolHandle(context, metadata),
    assertOpen,
    defaultTimeoutMs,
  )
  const registrar = {
    registerTool: registry.registerTool,
    waitForToolsUntil: discovery.waitForToolsUntil,
  }

  const kit: WebMcpTestkit = {
    ...discovery,
    createToolSource: settings => createDocumentToolSource(kit, settings),
    registrar,
    toolManager: registrar,
    listTools: registry.listTools,
    exportManifest: () => createManifest(registry.snapshot()),
    callTool: createToolCaller(context),
    getCalls: history.getCalls,

    assertIdle: () => assertIdle(pending),

    /**
     * Stops discovery and registration before cancelling outstanding calls.
     */
    dispose() {
      if (lifetime.signal.aborted) {
        return
      }

      const error = new WebMcpTestkitError(
        'DISPOSED',
        'This testkit has been disposed',
      )

      lifetime.abort(error)
      stopDiscovery()
      registry.dispose()

      for (const cancel of pending.values()) {
        cancel(error)
      }
    },
  }

  documentByKit.set(kit, {
    origin,
    signal: lifetime.signal,
    registry,
    createToolSource: (...args) => discovery.createToolSource(...args),
    createToolCaller: createToolCaller.bind(undefined, context),
  })

  return kit
}
