import { createWebMcpTestkit } from '../../core/createWebMcpTestkit.js'
import type { SchemaValidator } from '../../core/types.js'
import { createAjvValidator } from '../../validators/ajv.js'

export function createRunnerTestkit(
  validator: SchemaValidator | undefined,
  timeoutMs: number | undefined,
) {
  return createWebMcpTestkit({
    validator: validator ?? createAjvValidator(),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  })
}
