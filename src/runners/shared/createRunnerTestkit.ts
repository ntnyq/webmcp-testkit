import { createWebMcpTestkit } from '../../core/createWebMcpTestkit.js'
import type { WebMcpSetupOptions } from '../../core/types.js'
import { createAjvValidator } from '../../validators/ajv.js'

/**
 * Creates an isolated kit for a runner-managed test.
 * Uses a fresh Ajv validator unless the runner supplies a compiler.
 * @param options - Default settings and optional validator for this test.
 * @returns A fresh kit owned by the runner lifecycle.
 * @throws WebMcpTestkitError for invalid kit or history options.
 */
export function createRunnerTestkit({
  validator,
  ...options
}: WebMcpSetupOptions) {
  return createWebMcpTestkit({
    validator: validator ?? createAjvValidator(),
    ...options,
  })
}
