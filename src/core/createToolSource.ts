import { detachListener, isolateSignal } from './options.js'
import type { Tool, ToolMetadata, ToolSource } from './types.js'

/**
 * Private update operation shared only by the source and its observer.
 */
const publish = Symbol('publish')

/**
 * One in-memory observer. A new snapshot replaces the previous array only
 * when registration identities change, including same-name replacements.
 */
export class RegistrySource<Handle = Tool> extends EventTarget {
  #tools: readonly Handle[] = Object.freeze([])
  #handler: ToolSource<Handle>['onchange'] = null

  // Keep the property listener independent of addEventListener registrations
  // even when both APIs receive the same function.
  readonly #dispatchChange = (event: Event) => {
    this.#handler?.(event)
  }

  /**
   * Reads the current frozen snapshot without copying it.
   */
  get tools() {
    return this.#tools
  }

  /**
   * Reads the property listener independently of event subscriptions.
   */
  get onchange() {
    return this.#handler
  }

  /**
   * Updates the property listener.
   * @param handler - Callback for changes, or null to detach it.
   */
  set onchange(handler: ToolSource<Handle>['onchange']) {
    this.#handler = handler

    if (handler) {
      this.addEventListener('change', this.#dispatchChange)
    } else {
      this.removeEventListener('change', this.#dispatchChange)
    }
  }

  /**
   * Publishes a new array without mutating snapshots held by earlier readers.
   * @param tools - Fresh handles in discovery order, frozen as one array.
   */
  [publish](tools: Handle[]) {
    this.#tools = Object.freeze(tools)
  }
}

/**
 * Creates an initially empty source and schedules discovery after construction.
 * @param observers - Active observers owned by the kit.
 * @param snapshot - Sorted private metadata references identifying registrations.
 * @param expose - Makes an independent public tool bound to one registration.
 * @param settings - Instance receiving snapshots and its lifetime signal.
 * @returns A source that queues a final change on abort if tools were visible.
 */
export function createToolSource<Handle>(
  observers: Set<(disposed: boolean) => void>,
  snapshot: () => readonly ToolMetadata[],
  expose: (metadata: ToolMetadata) => Handle,
  settings: { source: RegistrySource<Handle>; owner: AbortSignal | undefined },
) {
  const { source, owner } = settings
  const signal = isolateSignal(owner)
  let previous: readonly ToolMetadata[] = []
  let queued = false

  /**
   * Publishes a change only if the active registration identities differ.
   */
  function refreshTools() {
    queued = false

    if (!observers.has(onRegistryChange)) {
      return
    }

    const current = snapshot()

    if (
      current.length === previous.length
      && current.every((item, index) => item === previous[index])
    ) {
      return
    }

    previous = current
    source[publish](current.map(expose))
    source.dispatchEvent(new Event('change'))
  }

  /**
   * Detaches the observer and clears its snapshot without dispatching events.
   */
  function stopObserving() {
    observers.delete(onRegistryChange)

    detachListener(signal, onAbort)

    previous = []
    source[publish]([])
  }

  /**
   * Queues the final change after the abort event when visible tools were removed.
   */
  function onAbort() {
    const notify = previous.length > 0

    stopObserving()

    if (notify) {
      queueMicrotask(() => source.dispatchEvent(new Event('change')))
    }
  }

  /**
   * Schedules one refresh per batch of synchronous changes.
   * @param disposed - Whether to detach immediately during kit teardown.
   */
  function onRegistryChange(disposed: boolean) {
    if (disposed) {
      stopObserving()
    } else if (!queued) {
      // Collapse synchronous mutations before exposing the next snapshot.
      queued = true
      queueMicrotask(refreshTools)
    }
  }

  if (signal?.aborted !== true) {
    observers.add(onRegistryChange)
    signal?.addEventListener('abort', onAbort, { once: true })
    onRegistryChange(false)
  }

  return source
}
