import { WebMcpTestkitError } from './errors.js'

export function serializeJson(value: unknown): string {
  try {
    // JSON.stringify can return undefined for unsupported root values.
    const serialized: unknown = JSON.stringify(value)

    if (typeof serialized !== 'string') {
      throw new TypeError('JSON.stringify returned undefined')
    }

    return serialized
  } catch (error) {
    throw new WebMcpTestkitError(
      'SERIALIZATION_ERROR',
      'Cannot serialize tool data',
      { cause: error },
    )
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function cloneJson(value: unknown): unknown {
  return JSON.parse(serializeJson(value))
}
