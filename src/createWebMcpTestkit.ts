import { createToolRegistry } from './createToolRegistry.js'
import { WebMcpTestkitError } from './errors.js'
import { cloneJson, isRecord, serializeJson } from './json.js'
import type {
  ToolCallRecord,
  WebMcpTestkit,
  WebMcpTestkitOptions,
} from './types.js'

const DEFAULT_TIMEOUT_MS = 1000

function assertTimeout(timeoutMs: number): void {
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

/**
 * Creates an isolated registry and executor without importing a test runner.
 * @param options - Explicit schema validator and optional call timeout.
 * @returns A testkit whose resources are released by dispose.
 */
export function createWebMcpTestkit(
  options: WebMcpTestkitOptions,
): WebMcpTestkit {
  if (typeof options?.validator?.compile !== 'function') {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'A SchemaValidator with a compile method is required',
    )
  }
  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  assertTimeout(defaultTimeoutMs)

  const pending = new Map<number, (reason: WebMcpTestkitError) => void>()
  const calls: ToolCallRecord[] = []
  let isDisposed = false

  function assertOpen(): void {
    if (isDisposed) {
      throw new WebMcpTestkitError('DISPOSED', 'This testkit has been disposed')
    }
  }

  const registry = createToolRegistry(options.validator, assertOpen)

  return {
    registrar: { registerTool: registry.registerTool },
    listTools: registry.listTools,

    async callTool(name, input = {}, callOptions = {}) {
      assertOpen()
      const record: ToolCallRecord = {
        id: calls.length + 1,
        toolName: name,
        status: 'pending',
      }
      calls.push(record)
      const controller = new AbortController()
      const { signal, timeoutMs = defaultTimeoutMs } = callOptions
      let timeout: ReturnType<typeof setTimeout> | undefined
      let onCallerAbort: (() => void) | undefined

      try {
        assertTimeout(timeoutMs)
        if (signal?.aborted) {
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

        const cancellation = Promise.withResolvers<never>()
        const cancel = (reason: WebMcpTestkitError): void => {
          if (controller.signal.aborted) {
            return
          }
          // Cancellation wins even when the callback rejects from its abort listener.
          cancellation.reject(reason)
          controller.abort(reason)
        }
        pending.set(record.id, cancel)
        onCallerAbort = () =>
          cancel(
            new WebMcpTestkitError('ABORTED', `Call aborted: ${name}`, {
              cause: signal?.reason,
            }),
          )

        // Attach rejection handlers before user-controlled serialization runs.
        // Copy input synchronously so later caller mutations cannot change it.
        const preparedInput = Promise.withResolvers<unknown>()
        const execution = (async () => {
          const clonedInput = await preparedInput.promise
          controller.signal.throwIfAborted()
          if (!isRecord(clonedInput)) {
            throw new WebMcpTestkitError(
              'INVALID_INPUT',
              'Tool input must serialize to an object',
            )
          }
          const issues = registration.validate(clonedInput)
          controller.signal.throwIfAborted()
          if (issues.length > 0) {
            throw new WebMcpTestkitError(
              'INVALID_INPUT',
              `Invalid input for ${name}`,
              { issues },
            )
          }

          let output: unknown
          try {
            output = await registration.execute(clonedInput, {
              signal: controller.signal,
            })
          } catch (error) {
            throw new WebMcpTestkitError(
              'EXECUTION_FAILED',
              `Tool callback failed: ${name}`,
              { cause: error },
            )
          }
          controller.signal.throwIfAborted()
          const serialized = serializeJson(output)
          controller.signal.throwIfAborted()
          const value: unknown = JSON.parse(serialized)
          return { serialized, value }
        })()
        const outcome = Promise.race([cancellation.promise, execution])
        try {
          signal?.addEventListener('abort', onCallerAbort, { once: true })
          if (signal?.aborted) {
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

        const result = await outcome
        record.status = 'succeeded'
        return result
      } catch (error) {
        const failure =
          error instanceof WebMcpTestkitError
            ? error
            : new WebMcpTestkitError(
                'EXECUTION_FAILED',
                `Call failed: ${name}`,
                { cause: error },
              )
        record.status = 'failed'
        record.errorCode = failure.code
        throw failure
      } finally {
        if (timeout !== undefined) {
          clearTimeout(timeout)
        }
        if (onCallerAbort) {
          signal?.removeEventListener('abort', onCallerAbort)
        }
        pending.delete(record.id)
      }
    },

    getCalls() {
      return calls.map(record => ({ ...record }))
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
