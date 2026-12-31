import type {
  ToolManager,
  ToolManagerTool,
  ToolDefinition,
  ToolAnnotations,
  NaturalLanguageProperties,
  ToolMetadata,
  RegisterToolOptions,
  WebMcpTestkit,
} from '../types.js'
import type { TARGET_ALIASES, WebMcpTarget } from './profiles.js'

/**
 * Options for December targets before the origin option was renamed.
 */
export type DocumentRegistrationOptions = Pick<
  RegisterToolOptions,
  'signal'
> & {
  /**
   * Additional origins allowed to invoke the tool.
   * @default []
   */
  exposedTo?: readonly string[]
}

/**
 * Registration options for source-based discovery.
 */
export type SourceRegistrationOptions = RegisterToolOptions & {
  /**
   * Ancestor origins or a single wildcard. The kit validates syntax only.
   * @default []
   */
  composedUnderAncestorOrigins?: readonly string[]
}

/**
 * A detached, read-only view of a specific registration.
 */
export type DocumentTool = Readonly<
  Required<Pick<ToolMetadata, 'name' | 'description' | 'title'>> & {
    /**
     * Registering window, null outside a browser or after disposal.
     */
    source: Window | null
    /**
     * Canonical origin, or "null" for a local-only kit.
     */
    origin: string
    /**
     * Optional input schema snapshot.
     */
    inputSchema: Record<string, unknown> | null
    /**
     * Optional result schema snapshot.
     */
    outputSchema: Record<string, unknown> | null
    /**
     * Behavior hints with snapshot defaults.
     */
    annotations: NonNullable<ToolMetadata['annotations']> | null
  }
>

/**
 * Discovered handle with receiver-bound execution.
 */
export type ExecutableTool<Result = unknown> = DocumentTool & {
  /**
   * Executes the registration captured by discovery.
   * @param input - JSON object or array, defaulting to an empty object.
   * @param options - Cancellation for this invocation.
   * @returns The target-specific result.
   * @example
   * ```typescript
   * const [tool] = await document.modelContext.getTools()
   * await tool.execute({ query: 'tea' })
   * ```
   */
  readonly execute: (
    input?: object,
    options?: { signal?: AbortSignal },
  ) => Promise<Result>
}

/**
 * Registration receivers with activation and cancellation events.
 */
export interface ToolEvents extends EventTarget {
  /**
   * Called when the callback starts.
   */
  ontoolactivated:
    | ((event: Event & { readonly toolName: string }) => void)
    | null
  /**
   * Called when an active execution is cancelled.
   */
  ontoolcancel: ToolEvents['ontoolactivated']
}

/**
 * Discovery shared by document-based targets.
 */
export interface DiscoveryContext<
  Handle = ExecutableTool<string>,
> extends EventTarget {
  /**
   * Called when the registered set changes.
   */
  ontoolchange: ((event: Event) => void) | null
  /**
   * Lists local handles in registry order.
   * @param options - Additional accepted provider origins.
   * @returns A new array of registration-bound handles.
   * @example
   * ```typescript
   * const tools = await document.modelContext.getTools()
   * console.log(tools.map(tool => tool.name))
   * ```
   */
  getTools: (options?: { fromOrigins?: readonly string[] }) => Promise<Handle[]>
}

/**
 * Registration and readiness methods exposed by each protocol.
 */
type RegistrationPort<Definition, Options> = Pick<
  ToolManager,
  'waitForToolsUntil'
> & {
  /**
   * Registers a tool using the selected metadata layout and origin options.
   * @param tool - Definition for this receiver.
   * @param options - Origin grants and registration lifetime.
   * @returns A promise settled after registration.
   * @example
   * ```typescript
   * await document.modelContext.registerTool({name:'ping',description:'Ping',execute:()=>true})
   * ```
   */
  registerTool: (tool: Definition, options?: Options) => Promise<void>
}

/**
 * Historical annotation dictionary used on document discovery targets.
 */
type BooleanHints = Pick<
  ToolAnnotations,
  'readOnlyHint' | 'untrustedContentHint' | 'consequentialHint' | 'debugging'
>

/**
 * Protocol metadata must be nested even when a definition comes from a variable.
 */
type ManagerDefinition<Hints> = Pick<ToolManagerTool, 'name' | 'execute'> & {
  /**
   * Optional agent description and schemas with the selected annotation vocabulary.
   */
  naturalLanguageProperties?:
    | (Omit<NaturalLanguageProperties, 'annotations'> & { annotations?: Hints })
    | undefined
} & { [Key in keyof NaturalLanguageProperties]?: never }

/**
 * Document receiver before the ToolManager split.
 */
export interface ModelContext
  extends
    DiscoveryContext<DocumentTool>,
    ToolEvents,
    RegistrationPort<
      Omit<ToolDefinition, 'annotations'> & { annotations?: BooleanHints },
      DocumentRegistrationOptions
    > {
  /**
   * Executes an original handle obtained from this context.
   * @param tool - Handle returned by getTools.
   * @param input - Optional JSON object or array.
   * @param options - Invocation lifetime.
   * @returns Text produced by the selected snapshot.
   * @example
   * ```typescript
   * const [tool] = await document.modelContext.getTools()
   * await document.modelContext.executeTool(tool)
   * ```
   */
  executeTool: (
    tool: DocumentTool,
    input?: object,
    options?: { signal?: AbortSignal },
  ) => Promise<string>
}

/**
 * Window registration on the split draft.
 */
export type SplitToolManager = RegistrationPort<
  ManagerDefinition<BooleanHints>,
  DocumentRegistrationOptions
>
  & ToolEvents

/**
 * Tool metadata shared by all ToolSource receivers.
 */
type SourceDefinition = ManagerDefinition<
  Omit<ToolAnnotations, keyof BooleanHints>
>

/**
 * Excludes inline options even when a caller passes a previously typed variable.
 * @template Definition - Metadata accepted by a two-argument registration API.
 */
export type WithoutInlineOptions<Definition> = Definition & {
  [Key in keyof SourceRegistrationOptions]?: never
}

/**
 * Tool dictionary for the December 29 draft and Chromium source snapshot.
 */
export type InlineToolManagerTool = SourceDefinition & SourceRegistrationOptions

/**
 * Registration with lifetime and origin grants on the tool dictionary.
 */
export type InlineToolManager = Pick<ToolManager, 'waitForToolsUntil'> & {
  /**
   * Registers a tool until its optional signal aborts.
   * @param tool - Definition with inline registration options.
   * @returns A promise settled after registration.
   * @example
   * ```typescript
   * import { installWebMcp } from 'webmcp-testkit/browser'
   * const kit = installWebMcp({ target: 'chrome-latest' })
   * const controller = new AbortController()
   * await kit.toolManager.registerTool({
   *   name: 'ping', execute: () => 'pong', signal: controller.signal,
   * })
   * controller.abort()
   * kit.dispose()
   * ```
   */
  registerTool: (tool: InlineToolManagerTool) => Promise<void>
}

/**
 * Chromium's single-argument registration API.
 */
export type ChromeToolManager = InlineToolManager

/**
 * Window registration on the December 24 draft with separate options.
 */
export type SourceToolManager = RegistrationPort<
  WithoutInlineOptions<SourceDefinition>,
  SourceRegistrationOptions
>

/**
 * Resolves aliases from the runtime map for literal factory arguments.
 */
type ResolvedTarget<T extends WebMcpTarget> =
  T extends keyof typeof TARGET_ALIASES ? (typeof TARGET_ALIASES)[T] : T

/**
 * Protocol receivers supported by a resolved snapshot.
 */
type Receivers<T> = T extends 'chrome-2026-12-24' | 'draft-2026-12-29'
  ? { toolManager: InlineToolManager; modelContext?: never }
  : T extends 'draft-2026-12-24'
    ? { toolManager: SourceToolManager; modelContext?: never }
    : T extends 'draft-2026-12-18'
      ? { toolManager: SplitToolManager; modelContext: DiscoveryContext }
      : { modelContext: ModelContext; toolManager?: never }

/**
 * Narrows both the resolved date and the available protocol receivers.
 */
export type TargetTestkit<T extends WebMcpTarget> = T extends WebMcpTarget
  ? Omit<WebMcpTestkit, 'toolManager' | 'modelContext' | 'target'> & {
      /**
       * Dated contract selected by the factory.
       */
      readonly target: ResolvedTarget<T>
    } & Receivers<ResolvedTarget<T>>
  : never
