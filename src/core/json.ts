import { WebMcpTestkitError } from './errors.js'

/**
 * Encodes a value with JSON.stringify.
 * @param value - Tool data to encode.
 * @returns JSON text after any custom toJSON conversion.
 * @throws WebMcpTestkitError with SERIALIZATION_ERROR if encoding throws
 * or produces no JSON text.
 */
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

/**
 * Checks for a non-null object other than an array, regardless of prototype.
 * @param value - Candidate object.
 * @returns Whether the value is a non-null, non-array object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Round-trips a value through JSON to detach it and apply JSON conversions.
 * @param value - Source value to snapshot.
 * @returns The parsed JSON representation of the source.
 * @throws WebMcpTestkitError if serialization fails.
 */
export function cloneJson(value: unknown): unknown {
  return JSON.parse(serializeJson(value))
}
