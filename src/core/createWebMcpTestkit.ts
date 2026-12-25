import { createToolRegistry } from './createToolRegistry.js'
import type { Registration } from './createToolRegistry.js'
import { WebMcpTestkitError } from './errors.js'
import { cloneJson, isRecord, serializeJson } from './json.js'
import { readCallOptions } from './options.js'
import type {
  ToolCallRecord,
  WebMcpTestkit,
  WebMcpTestkitOptions,
} from './types.js'

const DEFAULT_TIMEOUT_MS = 1000

function assertTimeout(timeoutMs: number) {
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'timeoutMs must be a positive 32-bit integer',
    )
  }
}

function getDefaultTimeout(options: Partial<WebMcpTestkitOptions> | undefined) {
  if (typeof options?.validator?.compile !== 'function') {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'A SchemaValidator with a compile method is required',
    )
  }

  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  assertTimeout(defaultTimeoutMs)

  return defaultTimeoutMs
}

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

  const { validate, execute } = registration
  const issues = validate(clonedInput)

  if (!Array.isArray(issues)) {
    // Observe rejected promises from accidentally asynchronous validators.
    Promise.resolve(issues).catch(() => undefined)

    throw new TypeError(
      'Validation must synchronously return an array of issues',
    )
  }

  signal.throwIfAborted()

  if (issues.length > 0) {
    throw new WebMcpTestkitError('INVALID_INPUT', `Invalid input for ${name}`, {
      issues,
    })
  }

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

  return {
    serialized,
    value,
  }
}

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
    start(registration: Registration, input: unknown) {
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
        preparedInput.resolve(cloneJson(input))
      } catch (error) {
        preparedInput.reject(error)
      }

      return withCleanup(outcome, cleanup)
    },
  }
}

interface CallContext {
  assertOpen: () => void
  registry: ReturnType<typeof createToolRegistry>
  defaultTimeoutMs: number
  pending: Map<number, (reason: WebMcpTestkitError) => void>
  calls: ToolCallRecord[]
}

function createCaller({
  assertOpen,
  registry,
  defaultTimeoutMs,
  pending,
  calls,
}: CallContext): WebMcpTestkit['callTool'] {
  return async function callTool(name, input = {}, callOptions = {}) {
    assertOpen()
    const record: ToolCallRecord = {
      id: calls.length + 1,
      toolName: name,
      status: 'pending',
    }

    calls.push(record)

    try {
      const { signal, timeoutMs } = readCallOptions(
        callOptions,
        defaultTimeoutMs,
      )

      assertTimeout(timeoutMs)
      assertOpen()

      if (signal?.aborted === true) {
        throw new WebMcpTestkitError('ABORTED', `Call aborted: ${name}`, {
          cause: signal.reason,
        })
      }

      const registration = registry.get(name)

      if (!registration) {
        throw new WebMcpTestkitError(
          'TOOL_NOT_FOUND',
          `Tool not found: ${name}`,
        )
      }

      const call = createCall(name, signal, timeoutMs)

      pending.set(record.id, call.cancel)
      const result = await call.start(registration, input)

      record.status = 'succeeded'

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
      pending.delete(record.id)
    }
  }
}

/**
 * Creates an isolated registry and executor without importing a test runner.
 * @param options - Explicit schema validator and optional call timeout.
 * @returns A testkit whose resources are released by dispose.
 */
export function createWebMcpTestkit(
  options: WebMcpTestkitOptions,
): WebMcpTestkit {
  const defaultTimeoutMs = getDefaultTimeout(options)
  const pending = new Map<number, (reason: WebMcpTestkitError) => void>()
  const calls: ToolCallRecord[] = []
  let isDisposed = false

  function assertOpen() {
    if (isDisposed) {
      throw new WebMcpTestkitError('DISPOSED', 'This testkit has been disposed')
    }
  }

  const registry = createToolRegistry(options.validator, assertOpen)

  return {
    registrar: { registerTool: registry.registerTool },
    listTools: registry.listTools,

    callTool: createCaller({
      assertOpen,
      registry,
      defaultTimeoutMs,
      pending,
      calls,
    }),
    getCalls() {
      return calls.map(record => ({
        ...record,
      }))
    },

    assertIdle() {
      if (pending.size > 0) {
        const names = calls
          .filter(record => pending.has(record.id))
          .map(record => `${record.toolName} (#${record.id})`)

        throw new WebMcpTestkitError(
          'PENDING_CALLS',
          `${pending.size} tool call(s) still pending: ${names.join(', ')}`,
        )
      }
    },

    dispose() {
      if (isDisposed) {
        return
      }

      isDisposed = true
      registry.dispose()

      for (const cancel of pending.values()) {
        cancel(
          new WebMcpTestkitError(
            'DISPOSED',
            'Testkit disposed during execution',
          ),
        )
      }
    },
  }
}
