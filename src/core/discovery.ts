import type { createToolRegistry } from './createToolRegistry.js'
import { createToolSource, RegistrySource } from './createToolSource.js'
import { WebMcpTestkitError } from './errors.js'
import { assertSignal, assertTimeout, readCallOptions } from './options.js'
import type {
  Tool,
  ToolMetadata,
  ToolSourceOptions,
  WaitForToolsOptions,
} from './types.js'

/**
 * A synchronous probe returns undefined until the requested state exists.
 * Successful probes return a tool or true, including for an empty registry.
 */
type Probe<T> = () => T | undefined

/**
 * Tracks one registration, removal or readiness condition without polling.
 * @param waits - Pending probes notified by registry and readiness changes.
 * @param probe - Reads the current state without executing a callback.
 * @param label - Condition shown in cancellation and timeout diagnostics.
 * @param options - Validated cancellation and timeout settings.
 * @returns A matching tool or true when the requested state is reached.
 * @throws WebMcpTestkitError on abort, timeout or disposal.
 */
async function observeCondition<T>(
  waits: Set<(disposed: boolean) => void>,
  probe: Probe<T>,
  label: string,
  { timeoutMs, signal }: ReturnType<typeof readCallOptions>,
) {
  const pending = Promise.withResolvers<T>()

  /**
   * Rejects this wait with the caller’s cancellation reason as its cause.
   */
  function onWaitAbort() {
    pending.reject(
      new WebMcpTestkitError('ABORTED', `Wait aborted: ${label}`, {
        cause: signal?.reason,
      }),
    )
  }

  /**
   * Resolves the first matching state or rejects on teardown.
   * @param disposed - Whether the kit is shutting down.
   */
  function checkCondition(disposed: boolean) {
    if (disposed) {
      clearTimeout(timer)
      pending.reject(
        new WebMcpTestkitError(
          'DISPOSED',
          `Testkit disposed while waiting for ${label}`,
        ),
      )

      return
    }

    const match = probe()

    if (match !== undefined) {
      // Capture a transient match before a same-turn replacement.
      waits.delete(checkCondition)
      pending.resolve(match)
    }
  }

  const timer = setTimeout(() => {
    pending.reject(
      new WebMcpTestkitError('TIMED_OUT', `Timed out waiting for ${label}`),
    )
  }, timeoutMs)

  waits.add(checkCondition)

  try {
    signal?.addEventListener('abort', onWaitAbort, { once: true })

    if (signal?.aborted === true) {
      onWaitAbort()
    } else {
      checkCondition(false)
    }

    return await pending.promise
  } finally {
    waits.delete(checkCondition)
    clearTimeout(timer)
    signal?.removeEventListener('abort', onWaitAbort)
  }
}

/**
 * Separates the kit's readiness deadline from the timeout of each waiter.
 * A cancelled waiter leaves all initialization promises alone.
 * @param assertOpen - Guards against work after disposal.
 * @param defaultTimeoutMs - Maximum hold duration and default wait in milliseconds.
 * @returns Wait operations and readiness tracking for a single kit.
 */
function createDiscoveryWaits(
  assertOpen: () => void,
  defaultTimeoutMs: number,
) {
  const waits = new Set<(disposed: boolean) => void>()
  const holds = new Set<ReturnType<typeof setTimeout>>()

  /**
   * Rechecks all pending conditions synchronously after a state change.
   */
  function notifyWaiters() {
    for (const checkCondition of waits) {
      checkCondition(false)
    }
  }

  /**
   * Defers readiness until settlement or the default timeout.
   * @param promise - Initialization whose rejection also releases the hold.
   * @throws WebMcpTestkitError if the kit is disposed.
   */
  function waitForToolsUntil(promise: PromiseLike<unknown>) {
    assertOpen()

    /**
     * Releases this hold once and rechecks readiness.
     */
    function releaseHold() {
      // A late settlement after timeout or disposal must not release another hold.
      if (holds.delete(timer)) {
        clearTimeout(timer)
        notifyWaiters()
      }
    }

    const timer = setTimeout(releaseHold, defaultTimeoutMs)

    holds.add(timer)
    Promise.resolve(promise).then(releaseHold, releaseHold)
  }

  /**
   * Validates options before subscribing to discovery changes.
   * @param label - Condition shown in timeout and abort errors.
   * @param probe - Returns undefined while the condition is unmet.
   * @param options - Timeout and cancellation overrides for this wait.
   * @returns A promise for the first defined probe result.
   * @throws WebMcpTestkitError for invalid options or a disposed kit.
   */
  function waitForCondition<T>(
    label: string,
    probe: Probe<T>,
    options: WaitForToolsOptions = {},
  ) {
    assertOpen()
    const settings = readCallOptions(options, defaultTimeoutMs)

    assertTimeout(settings.timeoutMs)
    assertOpen()

    return observeCondition(waits, probe, label, settings)
  }

  return {
    waitForCondition,
    notifyWaiters,
    waitForToolsUntil,
    /**
     * Returns true when no holds remain and undefined while waiting.
     */
    probeReadiness: () => (holds.size === 0 ? true : undefined),
    /**
     * Rejects pending waits and clears all readiness timers.
     */
    dispose() {
      for (const checkCondition of waits) {
        checkCondition(true)
      }

      for (const timer of holds) {
        clearTimeout(timer)
      }

      holds.clear()
    },
  }
}

/**
 * Connects document and test observers to the same synchronous change stream.
 * @param registry - Registry of the current kit.
 * @param conditions - Readiness and registration waits.
 * @param observers - Source and document receivers.
 * @returns Cleanup that detaches observers and rejects pending waits.
 */
function observeRegistry(
  registry: ReturnType<typeof createToolRegistry>,
  conditions: ReturnType<typeof createDiscoveryWaits>,
  observers: Set<(disposed: boolean) => void>,
) {
  registry.onChange(() => {
    for (const update of observers) {
      update(false)
    }

    conditions.notifyWaiters()
  })

  /**
   * Detaches tool sources before rejecting waits and releasing holds.
   */
  return function stopDiscovery() {
    for (const update of observers) {
      update(true)
    }

    observers.clear()
    conditions.dispose()
  }
}

/**
 * Coordinates local discovery and independent readiness holds for one kit.
 * @param registry - Registration identities and current metadata.
 * @param expose - Creates a public handle bound to the captured identity.
 * @param assertOpen - Prevents observation after disposal.
 * @param defaultTimeoutMs - Maximum hold time and default wait timeout.
 * @returns Discovery helpers and the teardown operation for the owning kit.
 */
export function createDiscovery(
  registry: ReturnType<typeof createToolRegistry>,
  expose: (metadata: ToolMetadata) => Tool,
  assertOpen: () => void,
  defaultTimeoutMs: number,
) {
  const observers = new Set<(disposed: boolean) => void>()
  const conditions = createDiscoveryWaits(assertOpen, defaultTimeoutMs)

  const stopDiscovery = observeRegistry(registry, conditions, observers)

  return {
    dispose: stopDiscovery,
    /**
     * Shares registry notifications and observation lifetime with browser receivers.
     */
    observers,
    waitForToolsUntil: conditions.waitForToolsUntil,
    /**
     * Observes changes to the current tool list.
     * @param options - Optional lifetime signal for this source.
     * @param snapshot - Registration identities visible to the caller.
     * @param makeTool - Binds a visible handle to its document lifetime.
     * @returns An initially empty source populated in a microtask.
     * @throws WebMcpTestkitError for an invalid signal or a disposed kit.
     */
    createToolSource(
      options: ToolSourceOptions = {},
      snapshot = registry.snapshot,
      makeTool = expose,
    ) {
      const { signal } = options

      assertSignal(signal)
      assertOpen()

      return createToolSource(observers, snapshot, makeTool, {
        source: new RegistrySource(),
        owner: signal,
      })
    },
    /**
     * Waits for a matching registration.
     * @param name - Exact tool name.
     * @param options - Timeout and cancellation for this wait.
     * @returns A handle bound to the observed registration.
     */
    async waitForTool(name: string, options?: WaitForToolsOptions) {
      return conditions.waitForCondition(
        name,
        () => {
          const registration = registry.findRegistration(name)

          return registration && expose(registration.metadata)
        },
        options,
      )
    },
    /**
     * Waits until a tool name is absent.
     * @param name - Exact tool name.
     * @param options - Timeout and cancellation for this wait.
     * @returns A promise that resolves immediately if already absent.
     */
    async waitForToolRemoval(name: string, options?: WaitForToolsOptions) {
      await conditions.waitForCondition(
        `removal of ${name}`,
        () => (registry.findRegistration(name) ? undefined : true),
        options,
      )
    },
    /**
     * Waits for all readiness holds to end.
     * @param options - Timeout and cancellation for this wait.
     * @returns A promise that resolves even when initialization rejects.
     */
    async waitForToolsReady(options?: WaitForToolsOptions) {
      await conditions.waitForCondition(
        'tool readiness',
        conditions.probeReadiness,
        options,
      )
    },
  }
}
