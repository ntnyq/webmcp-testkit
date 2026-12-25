import { WebMcpTestkitError } from './errors.js'
import { cloneJson, isRecord } from './json.js'
import { assertSignal } from './options.js'
import type {
  RegisterToolOptions,
  SchemaValidator,
  ToolDefinition,
  ToolMetadata,
} from './types.js'

export interface Registration {
  metadata: ToolMetadata
  execute: ToolDefinition['execute']
  validate: ReturnType<SchemaValidator['compile']>
  release: () => void
}

const RE_TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/u

function captureTool(tool: ToolDefinition | null | undefined) {
  if (tool == null) {
    throw new WebMcpTestkitError('INVALID_TOOL', 'Expected a tool definition')
  }

  const { name, description, title, execute } = tool

  if (
    typeof name !== 'string' ||
    !RE_TOOL_NAME.test(name) ||
    typeof description !== 'string' ||
    description.trim().length === 0 ||
    typeof execute !== 'function' ||
    (title !== undefined && typeof title !== 'string')
  ) {
    throw new WebMcpTestkitError(
      'INVALID_TOOL',
      'Invalid tool name, description, title or execute callback',
    )
  }

  const annotations = captureAnnotations(tool.annotations)

  return {
    name,
    description,
    title,
    execute,
    annotations,
  }
}

function captureAnnotations(annotations: ToolDefinition['annotations']) {
  if (annotations === undefined) {
    return undefined
  }

  if (isRecord(annotations)) {
    const snapshot = { ...annotations }

    if (
      Object.values(snapshot).every(
        hint => hint === undefined || typeof hint === 'boolean',
      )
    ) {
      return snapshot
    }
  }

  throw new WebMcpTestkitError(
    'INVALID_TOOL',
    'Tool annotations must contain boolean hints',
  )
}

function assertAvailable(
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

function compileSchema(
  tool: ToolDefinition,
  name: string,
  validator: SchemaValidator,
) {
  let inputSchema: Record<string, unknown> | undefined
  let validate: Registration['validate']

  try {
    const source = tool.inputSchema

    if (source !== undefined) {
      const schema = cloneJson(source)

      if (!isRecord(schema)) {
        throw new TypeError('inputSchema must serialize to an object')
      }

      inputSchema = schema
    }

    // Give the compiler a separate copy to preserve discovery metadata.
    validate = validator.compile(
      structuredClone(inputSchema ?? { type: 'object' }),
    )

    if (typeof validate !== 'function') {
      // An asynchronous compiler can reject after registration has failed.
      Promise.resolve(validate).catch(() => undefined)

      throw new TypeError(
        'SchemaValidator.compile must return a validation function',
      )
    }
  } catch (error) {
    throw new WebMcpTestkitError(
      'INVALID_SCHEMA',
      `Invalid schema for ${name}`,
      { cause: error },
    )
  }

  return {
    inputSchema,
    validate,
  }
}

function compareToolNames(left: ToolMetadata, right: ToolMetadata) {
  if (left.name === right.name) {
    return 0
  }

  return left.name < right.name ? -1 : 1
}

export function createToolRegistry(
  validator: SchemaValidator,
  assertOpen: () => void,
) {
  const registrations = new Map<string, Registration>()

  // oxlint-disable-next-line require-await -- Registration failures must reject a promise.
  async function registerTool(
    tool: ToolDefinition,
    options: RegisterToolOptions = {},
  ) {
    assertOpen()
    const { name, description, title, execute, annotations } = captureTool(tool)
    const { signal } = options

    assertSignal(signal)

    assertOpen()
    assertAvailable(registrations, name, signal)

    const { inputSchema, validate } = compileSchema(tool, name, validator)
    const metadata: ToolMetadata = {
      name,
      description,
      ...(title === undefined ? {} : { title }),
      ...(inputSchema === undefined ? {} : { inputSchema }),
      ...(annotations === undefined ? {} : { annotations }),
    }
    const registration: Registration = {
      metadata,
      execute,
      validate,
      release() {
        signal?.removeEventListener('abort', registration.release)

        if (registrations.get(name) === registration) {
          registrations.delete(name)
        }
      },
    }

    // Serialization and custom compilers may synchronously abort or dispose.
    assertOpen()
    assertAvailable(registrations, name, signal)
    signal?.addEventListener('abort', registration.release, { once: true })
    registrations.set(name, registration)
  }

  function listTools(): readonly ToolMetadata[] {
    return [...registrations.values()]
      .map(({ metadata }) => structuredClone(metadata))
      .toSorted(compareToolNames)
  }

  return {
    registerTool,
    listTools,
    get(name: string): Registration | undefined {
      return registrations.get(name)
    },

    dispose() {
      for (const registration of registrations.values()) {
        registration.release()
      }
    },
  }
}
