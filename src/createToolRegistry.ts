import { WebMcpTestkitError } from './errors.js'
import { cloneJson, isRecord } from './json.js'
import type {
  RegisterToolOptions,
  SchemaValidator,
  ToolDefinition,
  ToolMetadata,
} from './types.js'

interface Registration {
  metadata: ToolMetadata
  execute: ToolDefinition['execute']
  validate: ReturnType<SchemaValidator['compile']>
  release: () => void
}

const RE_TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/u

function validateTool(tool: ToolDefinition): void {
  if (
    !tool ||
    typeof tool.name !== 'string' ||
    !RE_TOOL_NAME.test(tool.name) ||
    typeof tool.description !== 'string' ||
    tool.description.trim().length === 0 ||
    typeof tool.execute !== 'function' ||
    (tool.title !== undefined && typeof tool.title !== 'string')
  ) {
    throw new WebMcpTestkitError(
      'INVALID_TOOL',
      'Invalid tool name, description, title or execute callback',
    )
  }
  if (
    tool.annotations !== undefined &&
    (!isRecord(tool.annotations) ||
      Object.values(tool.annotations).some(
        hint => hint !== undefined && typeof hint !== 'boolean',
      ))
  ) {
    throw new WebMcpTestkitError(
      'INVALID_TOOL',
      'Tool annotations must contain boolean hints',
    )
  }
}

export function createToolRegistry(
  validator: SchemaValidator,
  assertOpen: () => void,
) {
  const registrations = new Map<string, Registration>()

  function assertAvailable(name: string, signal?: AbortSignal): void {
    assertOpen()
    if (registrations.has(name)) {
      throw new WebMcpTestkitError(
        'DUPLICATE_TOOL',
        `Tool already registered: ${name}`,
      )
    }
    if (signal?.aborted) {
      throw new WebMcpTestkitError('ABORTED', 'Registration was aborted', {
        cause: signal.reason,
      })
    }
  }

  return {
    // oxlint-disable-next-line require-await -- Registration failures must reject a promise.
    async registerTool(
      tool: ToolDefinition,
      options: RegisterToolOptions = {},
    ): Promise<void> {
      assertOpen()
      validateTool(tool)
      const { name, description, title, execute, annotations } = tool
      const { signal } = options
      assertAvailable(name, signal)

      let inputSchema: Record<string, unknown> | undefined
      let validate: Registration['validate']
      try {
        if (tool.inputSchema !== undefined) {
          const schema = cloneJson(tool.inputSchema)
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

      const metadata: ToolMetadata = {
        name,
        description,
        ...(title === undefined ? {} : { title }),
        ...(inputSchema === undefined ? {} : { inputSchema }),
        ...(annotations === undefined
          ? {}
          : { annotations: { ...annotations } }),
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
      assertAvailable(name, signal)
      signal?.addEventListener('abort', registration.release, { once: true })
      registrations.set(name, registration)
    },

    get(name: string): Registration | undefined {
      return registrations.get(name)
    },

    listTools(): readonly ToolMetadata[] {
      return [...registrations.values()]
        .map(({ metadata }) => structuredClone(metadata))
        .toSorted((left, right) => {
          if (left.name === right.name) {
            return 0
          }
          return left.name < right.name ? -1 : 1
        })
    },

    dispose(): void {
      for (const registration of registrations.values()) {
        registration.release()
      }
    },
  }
}
