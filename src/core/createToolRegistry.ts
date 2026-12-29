import { WebMcpTestkitError } from './errors.js'
import { cloneJson, isRecord } from './json.js'
import { assertSignal, detachListener, isolateSignal } from './options.js'
import { parseOrigins } from './origins.js'
import type { WebMcpProfile } from './targets/profiles.js'
import type {
  RegisterToolOptions,
  SchemaValidator,
  ToolDefinition,
  ToolManagerTool,
  ToolMetadata,
} from './types.js'

/**
 * State retained for one registration, even if a later tool reuses its name.
 */
export interface Registration {
  /**
   * Private cross-origin grants captured before schema compilation.
   */
  exposedToOrigins: readonly string[]
  /**
   * Snapshot used to produce independent discovery results.
   */
  metadata: ToolMetadata
  /**
   * Callback captured when the tool was registered.
   */
  execute: ToolDefinition['execute']
  /**
   * Synchronous input check compiled for this registration.
   */
  validateInput: ReturnType<SchemaValidator['compile']>
  /**
   * Result check, absent when disabled or when no output schema was supplied.
   */
  validateOutput: ReturnType<SchemaValidator['compile']> | undefined
  /**
   * Detaches the abort listener and removes only this registration.
   */
  release: () => void
}

/**
 * Accepts 1–128 ASCII letters, digits, underscores, dots or hyphens.
 */
const RE_TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/u

/**
 * Selects flat or nested metadata and records whether both schemas are required.
 * @param tool - Flat definition or manager registration.
 * @returns The metadata and whether it came from nested properties.
 * @throws WebMcpTestkitError with INVALID_TOOL for malformed properties.
 */
function readToolProperties(tool: ToolDefinition | ToolManagerTool) {
  const nested = 'naturalLanguageProperties' in tool
  let properties: Omit<ToolMetadata, 'name'> | undefined

  if (nested) {
    properties = tool.naturalLanguageProperties
  } else if ('description' in tool) {
    properties = tool
  }

  // Tools without agent metadata still participate in document discovery.
  if (properties === undefined) {
    return {
      nested: false,
      properties: { description: '' } as Omit<ToolMetadata, 'name'>,
    }
  }

  if (
    !isRecord(properties)
    || typeof properties.description !== 'string'
    || !properties.description.trim()
  ) {
    throw new WebMcpTestkitError(
      'INVALID_TOOL',
      'Invalid natural language properties',
    )
  }

  return {
    nested,
    properties,
  }
}

/**
 * Checks required fields and captures the callback before schema compilation.
 * @param tool - Unchecked registration supplied by the caller.
 * @param vocabulary - Optional protocol restriction on annotation keys.
 * @returns Checked fields and the source properties for schema capture.
 * @throws WebMcpTestkitError with INVALID_TOOL for malformed definitions.
 */
function captureTool(
  tool: ToolDefinition | ToolManagerTool | null | undefined,
  vocabulary?: WebMcpProfile['annotations'],
) {
  if (tool == null || typeof tool !== 'object') {
    throw new WebMcpTestkitError('INVALID_TOOL', 'Expected a tool definition')
  }

  const { name, execute } = tool
  const { nested, properties } = readToolProperties(tool)
  const { description, title } = properties

  if (
    typeof name !== 'string'
    || !RE_TOOL_NAME.test(name)
    || typeof execute !== 'function'
    || (title !== undefined && typeof title !== 'string')
  ) {
    throw new WebMcpTestkitError(
      'INVALID_TOOL',
      'Invalid tool name, description, title or execute callback',
    )
  }

  const annotations = captureAnnotations(properties.annotations, vocabulary)

  return {
    name,
    description,
    title,
    execute,
    annotations,
    properties,
    nested,
  }
}

/**
 * Allowed strings for named hints. Other defined hints must be booleans.
 */
const ANNOTATION_VALUES = new Map<string, string[]>([
  ['effectHint', ['unknown', 'none', 'modifies', 'consequential']],
  ['outputTrustHint', ['unknown', 'trusted', 'untrusted']],
  ['audienceHint', ['unknown', 'user', 'developer']],
])

/**
 * Boolean hints accepted before the enum vocabulary was introduced.
 */
const BOOLEAN_HINTS = new Set([
  'readOnlyHint',
  'untrustedContentHint',
  'consequentialHint',
  'debugging',
])

/**
 * Checks draft enums and preserves legacy boolean hints.
 * @param annotations - Optional hints from the definition.
 * @param vocabulary - Enforce one protocol vocabulary, or accept both for fixtures.
 * @returns A shallow snapshot, or undefined when annotations are absent.
 * @throws WebMcpTestkitError with INVALID_TOOL for an invalid hint.
 */
function captureAnnotations(
  annotations: ToolDefinition['annotations'],
  vocabulary?: WebMcpProfile['annotations'],
) {
  if (annotations === undefined) {
    return undefined
  }

  if (isRecord(annotations)) {
    const snapshot = { ...annotations }

    const valid = Object.entries(snapshot).every(([key, hint]) => {
      if (vocabulary === 'enum' && !ANNOTATION_VALUES.has(key)) {
        return false
      }

      if (vocabulary === 'boolean' && !BOOLEAN_HINTS.has(key)) {
        return false
      }

      if (hint === undefined) {
        return true
      }

      const values = ANNOTATION_VALUES.get(key)

      return values
        ? typeof hint === 'string' && values.includes(hint)
        : typeof hint === 'boolean'
    })

    if (valid) {
      return snapshot
    }
  }

  throw new WebMcpTestkitError('INVALID_TOOL', 'Invalid tool annotation hint')
}

/**
 * Checks name uniqueness before reporting an aborted registration.
 * @param registrations - Live entries, including any added during compilation.
 * @param name - Requested tool name.
 * @param signal - Optional registration lifetime signal.
 * @throws WebMcpTestkitError with DUPLICATE_TOOL or ABORTED, in that order.
 */
function assertCanRegister(
  registrations: Map<string, Registration>,
  name: string,
  signal?: AbortSignal,
) {
  if (registrations.has(name)) {
    throw new WebMcpTestkitError(
      'DUPLICATE_TOOL',
      `Tool already registered: ${name}`,
    )
  }

  if (signal?.aborted === true) {
    throw new WebMcpTestkitError('ABORTED', 'Registration was aborted', {
      cause: signal.reason,
    })
  }
}

/**
 * Copies a schema through JSON before compilation.
 * @param properties - Flat or nested discovery metadata.
 * @param key - Schema to read from the metadata.
 * @param required - Whether an omitted schema must fail registration.
 * @returns An object snapshot or undefined for an omitted optional schema.
 * @throws TypeError for missing required schemas or non-object JSON values.
 * @throws WebMcpTestkitError if serialization fails.
 */
function captureSchema(
  properties: Omit<ToolMetadata, 'name'>,
  key: 'inputSchema' | 'outputSchema',
  required: boolean,
) {
  const source = properties[key]

  if (source === undefined && !required) {
    return undefined
  }

  if (source !== undefined) {
    const schema = cloneJson(source)

    if (isRecord(schema)) {
      return schema
    }
  }

  throw new TypeError(`${key} must serialize to an object`)
}

/**
 * Compiles private copies of the schemas and wraps failures as INVALID_SCHEMA.
 * @param tool - Captured definition with both schemas required for nested metadata.
 * @param validator - Synchronous compiler supplied by the kit.
 * @returns Discovery snapshots and checks for input and optional output.
 * @throws WebMcpTestkitError with INVALID_SCHEMA if copying or compilation fails.
 */
function compileSchemas(
  tool: ReturnType<typeof captureTool>,
  validator: SchemaValidator,
) {
  /**
   * Compiles a private copy without exposing the discovery snapshot.
   * @param schema - Captured schema or the default input schema.
   * @returns A synchronous validation function.
   * @throws TypeError if the compiler returns a non-function.
   */
  function compileSchema(schema: Record<string, unknown>) {
    const validate = validator.compile(structuredClone(schema))

    if (typeof validate !== 'function') {
      // An asynchronous compiler can reject after registration has failed.
      Promise.resolve(validate).catch(() => undefined)

      throw new TypeError(
        'SchemaValidator.compile must return a validation function',
      )
    }

    return validate
  }

  const { properties, nested, name } = tool

  try {
    const inputSchema = captureSchema(properties, 'inputSchema', nested)
    const outputSchema = captureSchema(properties, 'outputSchema', nested)

    const { title, description, annotations } = tool
    const metadata: ToolMetadata = {
      name,
      description,
      ...(title === undefined ? {} : { title }),
      ...(inputSchema === undefined ? {} : { inputSchema }),
      ...(outputSchema === undefined ? {} : { outputSchema }),
      ...(annotations === undefined ? {} : { annotations }),
    }

    return {
      metadata,
      validateInput: compileSchema(inputSchema ?? { type: 'object' }),
      validateOutput: outputSchema && compileSchema(outputSchema),
    }
  } catch (error) {
    throw new WebMcpTestkitError(
      'INVALID_SCHEMA',
      `Invalid schema for ${name}`,
      { cause: error },
    )
  }
}

/**
 * Orders names by code unit so discovery order is independent of locale.
 * @param left - First tool in the comparison.
 * @param right - Second tool in the comparison.
 * @returns -1, 0 or 1 for ascending, equal or descending names.
 */
function compareToolNames(left: ToolMetadata, right: ToolMetadata) {
  if (left.name === right.name) {
    return 0
  }

  return left.name < right.name ? -1 : 1
}

/**
 * Keeps metadata references private for identity comparisons. Public discovery
 * clones each snapshot before exposing it to callers.
 * @param registrations - Current entries indexed by tool name.
 * @returns Private metadata references sorted by tool name.
 */
function getSortedMetadata(registrations: Map<string, Registration>) {
  return [...registrations.values()]
    .map(entry => entry.metadata)
    .toSorted(compareToolNames)
}

/**
 * Clones each entry separately so the array retains the runner's prototype
 * when structuredClone comes from a host realm, as in Jest's VM environment.
 * @param registrations - Current entries indexed by tool name.
 * @returns Independent metadata copies sorted by tool name.
 */
function cloneSortedMetadata(registrations: Map<string, Registration>) {
  return getSortedMetadata(registrations).map(metadata =>
    structuredClone(metadata),
  )
}

/**
 * Creates the registration store for a single kit.
 * @param validator - Compiles each schema before the entry becomes visible.
 * @param assertOpen - Rejects registration if the owning kit has been disposed.
 * @param checkOutput - Apply compiled output validators during calls.
 * @returns Registration, discovery, lookup and cleanup operations.
 */
export function createToolRegistry(
  validator: SchemaValidator,
  assertOpen: () => void,
  checkOutput: boolean,
) {
  const registrations = new Map<string, Registration>()
  let changed: (() => void) | undefined

  /**
   * Registers the tool only after both schema checks have compiled.
   * @param tool - Flat or nested tool definition.
   * @param options - Optional signal controlling this registration.
   * @param vocabulary - Restrict protocol registrations while capturing hints once.
   * @returns A promise that rejects if validation or registration fails.
   */
  // oxlint-disable-next-line require-await -- Registration failures must reject a promise.
  async function registerTool(
    tool: ToolDefinition | ToolManagerTool,
    options: RegisterToolOptions = {},
    vocabulary?: WebMcpProfile['annotations'],
  ) {
    assertOpen()
    const captured = captureTool(tool, vocabulary)
    const { name } = captured
    const { signal } = options
    const exposedToOrigins = parseOrigins(options.exposedToOrigins)

    assertSignal(signal)

    assertOpen()
    assertCanRegister(registrations, name, signal)

    const compiled = compileSchemas(captured, validator)
    const lifetime = isolateSignal(signal)
    const registration: Registration = {
      exposedToOrigins,
      ...compiled,
      execute: captured.execute,
      validateOutput: checkOutput ? compiled.validateOutput : undefined,
      release() {
        detachListener(lifetime, registration.release)

        // A stale abort listener must not remove a replacement tool.
        if (registrations.get(name) === registration) {
          registrations.delete(name)
          changed?.()
        }
      },
    }

    // Serialization and custom compilers may synchronously abort or dispose.
    assertOpen()
    assertCanRegister(registrations, name, signal)
    lifetime?.addEventListener('abort', registration.release, { once: true })
    registrations.set(name, registration)
    changed?.()
  }

  return {
    registerTool,
    /**
     * Returns detached metadata in tool name order.
     */
    listTools: () => cloneSortedMetadata(registrations),
    /**
     * Returns private metadata references in tool name order.
     */
    snapshot: () => getSortedMetadata(registrations),
    /**
     * Sets the registry change callback.
     * @param listener - Runs after each insertion or removal.
     */
    onChange(listener: () => void) {
      changed = listener
    },
    /**
     * Looks up a live registration.
     * @param name - Exact tool name.
     * @param expected - Optional metadata identity of a discovered handle.
     * @returns The entry or undefined if absent or replaced.
     */
    findRegistration(name: string, expected?: ToolMetadata) {
      const entry = registrations.get(name)

      return expected && entry?.metadata !== expected ? undefined : entry
    },

    /**
     * Detaches all registration listeners without notifying discovery.
     */
    dispose() {
      changed = undefined

      for (const registration of registrations.values()) {
        registration.release()
      }
    },
  }
}
