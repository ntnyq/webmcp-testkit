import { createWebMcpTestkit } from '../../core/createWebMcpTestkit.js'
import type { WebMcpTarget } from '../../core/targets/profiles.js'
import type { WebMcpSetupOptions } from '../../core/types.js'
import { createAjvValidator } from '../../validators/ajv.js'

/**
 * Creates an isolated kit for a runner-managed test.
 * Uses a fresh Ajv validator unless the runner supplies a compiler.
 * @template T - Protocol snapshot or alias inferred from the setup options.
 * @param options - Default settings and optional validator for this test.
 * @returns A fresh kit owned by the runner lifecycle.
 * @throws WebMcpTestkitError for invalid kit or history options.
 */
export function createRunnerTestkit<T extends WebMcpTarget>({
  validator,
  ...options
}: WebMcpSetupOptions<T>) {
  return createWebMcpTestkit<T>({
    validator: validator ?? createAjvValidator(),
    ...options,
  })
}
