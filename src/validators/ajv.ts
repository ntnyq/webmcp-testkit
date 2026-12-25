import { Ajv2020 } from 'ajv/dist/2020.js'
import type { SchemaValidator } from '../core/types.js'

/**
 * Strict JSON Schema 2020-12 validation without input coercion or mutation.
 * @returns A synchronous schema compiler with structured validation issues.
 *
 * @example
 *
 * ```typescript
 * import { createAjvValidator } from 'webmcp-testkit/ajv'
 *
 * const validate = createAjvValidator().compile({ type: 'object' })
 *
 * console.log(validate(null)[0]?.keyword) // 'type'
 * ```
 */
export function createAjvValidator(): SchemaValidator {
  return {
    /**
     * Compiles a schema with an isolated Ajv instance.
     * @param schema - Synchronous JSON Schema 2020-12 definition.
     * @returns A validator returning an empty issue list on success.
     * @throws TypeError if the schema declares $async.
     * @throws Error if Ajv rejects the schema or cannot resolve a reference.
     */
    compile(schema) {
      // A per-registration compiler isolates $id namespaces and releases its cache
      // with the registration. External refs and async schemas are not supported.
      const ajv = new Ajv2020({
        strict: true,
        allErrors: true,
        coerceTypes: false,
        useDefaults: false,
        removeAdditional: false,
        ownProperties: true,
      })

      if (schema['$async'] !== undefined) {
        throw new TypeError('$async is not supported')
      }

      const validate = ajv.compile(schema)

      return input => {
        if (validate(input)) {
          return []
        }

        return (validate.errors ?? []).map(issue => ({
          path: issue.instancePath,
          keyword: issue.keyword,
          message: issue.message ?? 'Validation failed',
        }))
      }
    },
  }
}
