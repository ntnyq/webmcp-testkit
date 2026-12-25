import { Ajv2020 } from 'ajv/dist/2020.js'
import type { SchemaValidator } from '../core/types.js'

/**
 * Strict JSON Schema 2020-12 validation without input coercion or mutation.
 * @returns A synchronous schema compiler with structured validation issues.
 */
export function createAjvValidator(): SchemaValidator {
  return {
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
