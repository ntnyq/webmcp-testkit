import type { createToolRegistry } from './createToolRegistry.js'
import type { createDiscovery } from './discovery.js'
import { WebMcpTestkitError } from './errors.js'
import { assertSignal } from './options.js'
import { parseOrigins } from './origins.js'
import type { createProtocol } from './targets/protocol.js'
import type {
  CallToolOptions,
  ToolMetadata,
  ToolSourceOptions,
  WebMcpTestkit,
} from './types.js'

/**
 * Registration state and operations owned by one document.
 */
interface DocumentState {
  /**
   * Window constructor bound to the provider registry.
   */
  ToolSource: ReturnType<typeof createProtocol>['ToolSource']
  /**
   * Canonical document origin, absent for local-only kits.
   */
  origin: string | undefined
  /**
   * Aborted on disposal to invalidate remote clients.
   */
  signal: AbortSignal
  /**
   * Provider-owned registration identities and grants.
   */
  registry: ReturnType<typeof createToolRegistry>
  /**
   * Attaches a local or filtered observer to the provider.
   * @param options - Source lifetime settings.
   * @param snapshot - Reads the registrations visible to the caller.
   * @param makeTool - Creates a handle for each visible registration.
   * @returns A source owned by the provider’s discovery service.
   */
  createToolSource: ReturnType<typeof createDiscovery>['createToolSource']
  /**
   * Creates a caller pinned to the selected registration.
   * @param metadata - Private registration identity.
   * @param lifetime - Optional caller document lifetime for remote handles.
   * @returns A caller that rejects when the registration is replaced.
   */
  createToolCaller: (
    metadata: ToolMetadata,
    lifetime?: AbortSignal,
  ) => WebMcpTestkit['callTool']
}

/**
 * Keeps document lifetimes and grants out of public tool metadata.
 */
export const documentByKit = new WeakMap<WebMcpTestkit, DocumentState>()

/**
 * Restricts discovery and invocation to mutually authorized registrations.
 * @param target - Provider kit.
 * @param callerOrigin - Canonical origin of the requesting document.
 * @param acceptedOrigins - Provider origins accepted by the caller.
 * @returns A live view of same-origin tools and mutually authorized remote tools.
 * @throws WebMcpTestkitError with INVALID_OPTIONS if either origin is missing.
 */
export function createDocumentClient(
  target: WebMcpTestkit,
  callerOrigin: string | undefined,
  acceptedOrigins: readonly string[],
) {
  const provider = documentByKit.get(target)

  if (provider?.origin === undefined || callerOrigin === undefined) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'Cross-document access requires two document origins',
    )
  }

  const isSameOrigin = provider.origin === callerOrigin
  const acceptsProvider =
    isSameOrigin || acceptedOrigins.includes(provider.origin)
  const { registry } = provider

  /**
   * Checks both origin grants for cross-origin access.
   * @param metadata - Registration being listed or invoked.
   * @returns Whether the caller can discover and invoke this registration.
   */
  const isToolVisible = (metadata: ToolMetadata) => {
    return (
      isSameOrigin
      || (acceptsProvider
        && registry
          .findRegistration(metadata.name, metadata)
          ?.exposedToOrigins.includes(callerOrigin) === true)
    )
  }

  return {
    provider,
    /**
     * Reads the provider registry with the current grants.
     * @returns Visible registration identities in discovery order.
     */
    getVisibleTools: () => registry.snapshot().filter(isToolVisible),
    /**
     * Checks visibility before binding the call to the current registration.
     * @param name - Exact registered tool name.
     * @param input - Input to serialize in the provider kit.
     * @param options - Cancellation signal and timeout for this call.
     * @returns The provider’s serialized result and parsed value.
     * @throws WebMcpTestkitError with TOOL_NOT_FOUND for absent or hidden tools.
     */
    async callTool(name: string, input?: unknown, options?: CallToolOptions) {
      const entry = registry.findRegistration(name)

      if (!entry || !isToolVisible(entry.metadata)) {
        throw new WebMcpTestkitError('TOOL_NOT_FOUND', 'Tool unavailable')
      }

      return provider.createToolCaller(entry.metadata)(name, input, options)
    },
  }
}

/**
 * Links a source to both document lifetimes while preserving local semantics.
 * @param kit - Caller kit.
 * @param options - Observation lifetime, target and accepted origins.
 * @returns A local source or a filtered source bound to both documents.
 * @throws WebMcpTestkitError for unknown kits, invalid origins or disposed documents.
 */
export function createDocumentToolSource(
  kit: WebMcpTestkit,
  options: ToolSourceOptions = {},
) {
  const caller = documentByKit.get(kit)

  if (!caller) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'Unknown document')
  }

  const acceptedOrigins = parseOrigins(options.fromOrigins)
  const { target = kit, signal } = options

  if (target === kit) {
    return caller.createToolSource(signal === undefined ? {} : { signal })
  }

  assertSignal(signal)
  caller.signal.throwIfAborted()
  const { provider, getVisibleTools } = createDocumentClient(
    target,
    caller.origin,
    acceptedOrigins,
  )

  return provider.createToolSource(
    {
      signal: signal ? AbortSignal.any([signal, caller.signal]) : caller.signal,
    },
    getVisibleTools,
    metadata => {
      const invoke = provider.createToolCaller(metadata, caller.signal)

      return Object.freeze({
        ...structuredClone(metadata),
        /**
         * Invokes the original registration while the caller remains active.
         * @param input - Value to send to the provider.
         * @param settings - Per-call timeout and optional cancellation signal.
         * @returns The parsed tool result.
         * @throws WebMcpTestkitError if the caller is disposed or the call fails.
         */
        async execute(input?: unknown, settings?: CallToolOptions) {
          caller.signal.throwIfAborted()
          const result = await invoke(metadata.name, input, settings)

          return result.value
        },
      })
    },
  )
}
