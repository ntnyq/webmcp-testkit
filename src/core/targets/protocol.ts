import type { createToolRegistry } from '../createToolRegistry.js'
import { createToolSource, RegistrySource } from '../createToolSource.js'
import { WebMcpTestkitError } from '../errors.js'
import { assertSignal } from '../options.js'
import { parseOrigins } from '../origins.js'
import type {
  ToolManager,
  ToolAnnotations,
  ToolCallResult,
  ToolMetadata,
  WebMcpTestkit,
  ToolDefinition,
  ToolManagerTool,
} from '../types.js'
import type { WebMcpProfile } from './profiles.js'
import type {
  DocumentRegistrationOptions,
  SourceRegistrationOptions,
  DocumentTool,
  ExecutableTool,
  ToolEvents,
  DiscoveryContext,
  ModelContext,
  SplitToolManager,
  SourceToolManager,
  InlineToolManager,
} from './types.js'

/**
 * Carries a detached callback rejection across the latest protocol boundary.
 */
export class ToolExecutionError extends DOMException {
  /**
   * Snapshot of the rejection reason when it can be cloned.
   */
  override readonly cause: unknown

  /**
   * Keeps the rejection message even for non-cloneable data.
   * @param reason - Value thrown by the registered callback.
   */
  constructor(reason: unknown) {
    let message = 'Tool execution failed'

    try {
      message = String(
        reason !== null && typeof reason === 'object' && 'message' in reason
          ? reason.message
          : reason,
      )
    } catch {
      // A throwing getter must not replace the callback failure.
    }

    super(message, 'ToolExecutionError')

    try {
      this.cause = structuredClone(reason)
    } catch {
      this.cause = undefined
    }
  }
}

/**
 * Checks origin option names before converting them to internal grants.
 * @param profile - Registration contract.
 * @param options - Options supplied to the protocol receiver.
 * @returns Grants and signal for the shared registrar.
 */
function registrationOptions(
  profile: WebMcpProfile,
  options: DocumentRegistrationOptions & SourceRegistrationOptions,
) {
  const {
    exposedTo,
    exposedToOrigins,
    composedUnderAncestorOrigins: ancestors,
    signal,
  } = options

  if (
    profile.exposure === 'exposedTo'
      ? exposedToOrigins !== undefined || ancestors !== undefined
      : exposedTo !== undefined
  ) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      `Expected registration option ${profile.exposure}`,
    )
  }

  // Only the ancestor list permits a wildcard, and only as its sole item.
  if (!(
    Array.isArray(ancestors)
    && ancestors.length === 1
    && ancestors[0] === '*'
  )) {
    parseOrigins(ancestors)
  }

  const origins =
    profile.exposure === 'exposedTo' ? exposedTo : exposedToOrigins

  return {
    ...(origins === undefined ? {} : { exposedToOrigins: origins }),
    ...(signal === undefined ? {} : { signal }),
  }
}

/**
 * Builds the target-specific registration surface without restricting kit.registrar.
 * @param state - Protocol capabilities, shared readiness and registration operations.
 * @returns Registration methods for the document or manager.
 */
function registrationMethods(state: ProtocolContext) {
  const { profile, registry, registrar } = state

  return {
    /**
     * Validates the metadata layout before sharing the registry with fixtures.
     * @param tool - Registration dictionary from the selected receiver.
     * @param options - Origin grants and registration signal.
     * @returns A promise fulfilled when the tool becomes discoverable.
     */
    async registerTool(
      tool:
        | ((ToolDefinition | ToolManagerTool) & SourceRegistrationOptions)
        | null,
      options: DocumentRegistrationOptions & SourceRegistrationOptions = {},
    ) {
      const nested = profile.metadata === 'nested'

      if (
        tool == null
        || typeof tool !== 'object'
        || (nested
          ? [
              'description',
              'inputSchema',
              'outputSchema',
              'title',
              'annotations',
            ].some(key => key in tool)
          : 'naturalLanguageProperties' in tool || !('description' in tool))
      ) {
        throw new WebMcpTestkitError(
          'INVALID_TOOL',
          `Expected ${profile.metadata} tool metadata`,
        )
      }

      // Single-dictionary receivers ignore extra arguments, including signals.
      const grants = profile.inlineRegistrationOptions ? tool : options

      await registry.registerTool(
        tool,
        registrationOptions(profile, grants),
        profile.annotations,
      )
    },
    /**
     * Distinguishes omission from an explicitly supplied undefined value.
     * @param promise - Initialization work tracked by the kit.
     */
    waitForToolsUntil(promise: PromiseLike<unknown>) {
      if (!arguments.length) {
        throw new TypeError('Expected a readiness promise')
      }

      registrar.waitForToolsUntil(promise)
    },
  }
}

/**
 * Identifies activation and cancellation events dispatched by the executor.
 * @param event - Event delivered to a registration receiver.
 * @returns Whether the event includes the registered tool name.
 */
function isToolEvent(event: Event): event is Event & { toolName: string } {
  return 'toolName' in event && typeof event.toolName === 'string'
}

/**
 * Creates a receiver whose event handler properties are independent of listeners.
 * @returns An event target for activation and cancellation.
 */
function activationReceiver(): ToolEvents {
  const receiver: ToolEvents = Object.assign(new EventTarget(), {
    ontoolactivated: null,
    ontoolcancel: null,
  })

  for (const name of ['toolactivated', 'toolcancel'] as const) {
    receiver.addEventListener(name, event => {
      if (isToolEvent(event)) {
        receiver[`on${name}`]?.(event)
      }
    })
  }

  return receiver
}

/**
 * Applies defaults for the selected hint vocabulary.
 * @param hints - Optional annotations on the private registration.
 * @param profile - Snapshot capabilities.
 * @returns Detached attributes or null for an absent dictionary.
 */
function annotationDefaults(
  hints: ToolAnnotations | undefined,
  profile: WebMcpProfile,
): ToolAnnotations | null {
  if (!hints) {
    return null
  }

  if (profile.annotations === 'enum') {
    return {
      effectHint: hints.effectHint ?? 'unknown',
      outputTrustHint: hints.outputTrustHint ?? 'unknown',
      audienceHint: hints.audienceHint ?? 'unknown',
    }
  }

  return {
    readOnlyHint: hints.readOnlyHint ?? false,
    untrustedContentHint: hints.untrustedContentHint ?? false,
    consequentialHint: hints.consequentialHint ?? false,
    debugging: hints.debugging ?? false,
  }
}

/**
 * Captures the registering window and detached protocol attributes.
 * @param metadata - Private registration identity.
 * @param profile - Hint defaults for the current target.
 * @param origin - Document origin when configured.
 * @param lifetime - Disposal invalidates the source window.
 * @returns Flat handle fields without execution methods.
 */
function attributes(
  metadata: ToolMetadata,
  profile: WebMcpProfile,
  origin: string | undefined,
  lifetime: AbortSignal,
): DocumentTool {
  const { name, description, title, inputSchema, outputSchema, annotations } =
    structuredClone(metadata)
  const source = typeof window === 'undefined' ? null : window

  return {
    name,
    description,
    title: title ?? '',
    inputSchema: inputSchema ?? null,
    outputSchema: outputSchema ?? null,
    annotations: annotationDefaults(annotations, profile),
    origin: origin ?? 'null',
    get source() {
      return lifetime.aborted ? null : source
    },
  }
}

/**
 * Converts executor diagnostics only at the protocol boundary.
 * @param error - Failure retained in kit history.
 * @param profile - Determines how callback failures are exposed.
 * @throws A platform error or the caller's abort reason.
 */
function throwProtocolError(error: unknown, profile: WebMcpProfile): never {
  if (!(error instanceof WebMcpTestkitError)) {
    throw error
  }

  if (error.code === 'TOOL_NOT_FOUND') {
    throw new DOMException(error.message, 'NotFoundError')
  }

  if (error.code === 'ABORTED') {
    throw error.cause
  }

  if (error.code === 'DISPOSED' || error.code === 'TIMED_OUT') {
    throw new DOMException(error.message, 'AbortError')
  }

  if (error.code === 'INVALID_INPUT' || error.code === 'INVALID_OPTIONS') {
    throw new TypeError(error.message)
  }

  if (error.code === 'EXECUTION_FAILED' && profile.result === 'value') {
    throw new ToolExecutionError(error.cause)
  }

  throw new DOMException(error.message, 'OperationError')
}

/**
 * State shared by protocol receivers for a single document.
 */
interface ProtocolContext {
  /**
   * Snapshot capabilities.
   */
  profile: WebMcpProfile
  /**
   * Local metadata and registration lookup.
   */
  registry: ReturnType<typeof createToolRegistry>
  /**
   * Shared readiness and registration methods.
   */
  registrar: ToolManager
  /**
   * Browser observers attached to the same registry as kit sources.
   */
  observers: Set<(disposed: boolean) => void>
  /**
   * Creates a caller pinned to the original registration.
   */
  bind: (metadata: ToolMetadata) => WebMcpTestkit['callTool']
  /**
   * Disposal signal for this kit.
   */
  lifetime: AbortSignal
  /**
   * Canonical provider origin, absent for local kits.
   */
  origin: string | undefined
}

/**
 * Creates registration-bound handles with snapshot-specific result conversion.
 * @param context - Operations and lifetime of the registering document.
 * @returns Invocation and handle factories sharing one protocol error mapping.
 */
function createHandles({ bind, profile, origin, lifetime }: ProtocolContext) {
  async function invoke(
    metadata: ToolMetadata,
    input?: object,
    options?: { signal?: AbortSignal },
  ) {
    try {
      return await bind(metadata)(metadata.name, input, options)
    } catch (error) {
      return throwProtocolError(error, profile)
    }
  }

  function executable<Result>(
    metadata: ToolMetadata,
    result: (response: ToolCallResult) => Result,
  ): ExecutableTool<Result> {
    const handle = Object.assign(
      attributes(metadata, profile, origin, lifetime),
      {
        /**
         * Rejects detached methods and copies before looking up the registration.
         * @param input - Invocation data.
         * @param options - Per-call cancellation.
         * @returns The snapshot-specific result.
         */
        async execute(
          this: unknown,
          input?: object,
          options?: { signal?: AbortSignal },
        ) {
          if (this !== handle) {
            throw new TypeError('Expected the original Tool receiver')
          }

          return result(await invoke(metadata, input, options))
        },
      },
    )

    return Object.freeze(handle)
  }

  return {
    invoke,
    executable,
  }
}

/**
 * Installs toolchange on the discovery receiver, including split targets.
 * @param state - Document observer set and lifetime.
 * @param events - Registration receiver reused by document-only snapshots.
 * @returns The receiver that publishes registration changes.
 */
function changeReceiver(
  { profile, observers, lifetime }: ProtocolContext,
  events: ToolEvents,
) {
  const receiver =
    profile.registration === 'modelContext' ? events : new EventTarget()
  const context = Object.assign(receiver, {
    ontoolchange: null as DiscoveryContext['ontoolchange'],
  })

  context.addEventListener('toolchange', event => context.ontoolchange?.(event))
  observers.add(disposed => {
    if (!disposed) {
      queueMicrotask(() => {
        if (!lifetime.aborted) {
          context.dispatchEvent(new Event('toolchange'))
        }
      })
    }
  })

  return context
}

/**
 * Binds change notifications and handle identity to a document receiver.
 * @param state - Registry and snapshot settings.
 * @param events - Registration receiver for activation and cancellation.
 * @param handles - Factories for invoking discovered registrations.
 * @returns The model context with the methods supported by this target.
 */
function createModelContext(
  state: ProtocolContext,
  events: ToolEvents,
  handles: ReturnType<typeof createHandles>,
): ModelContext | DiscoveryContext {
  const { registry, profile, origin, lifetime } = state
  const { invoke, executable } = handles
  const identities = new WeakMap<DocumentTool, ToolMetadata>()

  const context = changeReceiver(state, events)

  const discover =
    <Handle>(
      expose: (metadata: ToolMetadata) => Handle,
    ): DiscoveryContext<Handle>['getTools'] =>
    // oxlint-disable-next-line require-await, typescript/require-await -- Discovery failures reject a promise.
    async (options = {}) => {
      lifetime.throwIfAborted()
      parseOrigins(options.fromOrigins)

      return registry.snapshot().map(expose)
    }

  if (profile.execution === 'modelContext') {
    return Object.assign(context, events, registrationMethods(state), {
      getTools: discover(metadata => {
        const handle = Object.freeze(
          attributes(metadata, profile, origin, lifetime),
        )

        identities.set(handle, metadata)

        return handle
      }),
      /**
       * Accepts only handles issued by this context.
       * @param tool - Handle identifying one local registration.
       * @param input - Optional JSON container.
       * @param options - Per-call cancellation.
       * @returns The serialized response, preserving Chromium string results.
       */
      async executeTool(
        tool: DocumentTool,
        input?: object,
        options?: { signal?: AbortSignal },
      ) {
        const metadata = identities.get(tool)

        if (!metadata) {
          throw new TypeError('Expected an original Tool handle')
        }

        const { value, serialized } = await invoke(metadata, input, options)

        return profile.result === 'text' && typeof value === 'string'
          ? value
          : serialized
      },
    }) satisfies ModelContext
  }

  return Object.assign(context, {
    getTools: discover(metadata =>
      executable(metadata, response => response.serialized),
    ),
  })
}

/**
 * Binds the window constructor to this document's observer set.
 * @param state - Document state and registration snapshot.
 * @param executable - Creates handles that return parsed JSON results.
 * @returns The local ToolSource constructor.
 */
function sourceConstructor(
  { lifetime, observers, registry }: ProtocolContext,
  executable: ReturnType<typeof createHandles>['executable'],
): new (
  source: Window,
  options?: { fromOrigins?: readonly string[]; signal?: AbortSignal },
) => RegistrySource<ExecutableTool> {
  return class ToolSource extends RegistrySource<ExecutableTool> {
    /**
     * The window selected when constructing the source.
     */
    get source() {
      return window
    }
    /**
     * Starts observation with an initially empty snapshot.
     * @param source - Window installed by the current kit.
     * @param options - Accepted origins and observer lifetime.
     */
    constructor(
      source: Window,
      options: { fromOrigins?: readonly string[]; signal?: AbortSignal } = {},
    ) {
      super()
      lifetime.throwIfAborted()

      if (source !== window) {
        throw new TypeError('ToolSource requires the installed window')
      }

      parseOrigins(options.fromOrigins)
      assertSignal(options.signal)
      createToolSource(
        observers,
        registry.snapshot,
        metadata => executable(metadata, response => response.value),
        { source: this, owner: options.signal },
      )
    }
  }
}

/**
 * Binds simulated receivers to a single registry.
 * @param state - Snapshot capabilities and document operations.
 * @returns Available receivers, event target and browser constructor.
 */
export function createProtocol(state: ProtocolContext) {
  const { profile } = state
  const ports: Pick<WebMcpTestkit, 'toolManager' | 'modelContext'> = {}
  const handles = createHandles(state)
  const events =
    profile.discovery === 'modelContext' ? activationReceiver() : undefined

  if (profile.registration === 'toolManager') {
    const methods = registrationMethods(state)

    ports.toolManager = events
      ? (Object.assign(events, methods) satisfies SplitToolManager)
      : (methods satisfies SourceToolManager & InlineToolManager)
  }

  if (events) {
    ports.modelContext = createModelContext(state, events, handles)
  }

  return {
    ports,
    events,
    ToolSource: sourceConstructor(state, handles.executable),
  }
}
