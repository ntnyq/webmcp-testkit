import type { WebMcpSetupOptions, WebMcpTestkit } from '../../core/types.js'
import { createRunnerTestkit } from './createRunnerTestkit.js'

export interface WebMcpFixtures {
  webmcp: WebMcpTestkit
}

export function createTestScope(
  signal: AbortSignal,
  { validator, timeoutMs }: WebMcpSetupOptions,
) {
  const webmcp = createRunnerTestkit(validator, timeoutMs)
  const onAbort = () => webmcp.dispose()

  if (signal.aborted) {
    onAbort()
  } else {
    signal.addEventListener('abort', onAbort, { once: true })
  }

  function cleanup() {
    signal.removeEventListener('abort', onAbort)

    try {
      webmcp.assertIdle()
    } finally {
      webmcp.dispose()
    }
  }

  return {
    webmcp,
    cleanup,
  }
}

export function createWebMcpFixture(options: WebMcpSetupOptions) {
  const defaults = { ...options }

  return async function webmcpFixture(
    { signal }: { signal: AbortSignal },
    use: (kit: WebMcpTestkit) => Promise<void>,
  ) {
    const { webmcp, cleanup } = createTestScope(signal, defaults)

    try {
      await use(webmcp)
    } finally {
      cleanup()
    }
  }
}
