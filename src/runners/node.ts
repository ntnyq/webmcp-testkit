import type { TestContext } from 'node:test'
import type { WebMcpSetupOptions, WebMcpTestkit } from '../core/types.js'
import { createTestScope } from './shared/createWebMcpFixture.js'

export type { WebMcpSetupOptions } from '../core/types.js'

/** Bind an isolated kit to the current node:test context. */
export function setupWebMcp(
  t: TestContext,
  options: WebMcpSetupOptions = {},
): WebMcpTestkit {
  const { webmcp, cleanup } = createTestScope(t.signal, options)

  t.after(cleanup)

  return webmcp
}
