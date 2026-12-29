import { createDocumentClient, documentByKit } from '../core/documents.js'
import { WebMcpTestkitError } from '../core/errors.js'
import type { WebMcpSnapshot } from '../core/targets/profiles.js'
import { installWebMcp } from './install.js'

/**
 * Lexical binding supplied by the Playwright init script.
 */
declare const webmcpSnapshot: WebMcpSnapshot

/**
 * Keeps abort controllers in the document and returns only serializable data.
 * @param key - Window property owned by the initialization script.
 * @returns Operations bound to a single document.
 * @throws WebMcpTestkitError if the registration ports are already in use.
 */
function createDocumentBridge(key: symbol) {
  const kit = installWebMcp({ target: webmcpSnapshot })
  const callControllers = new Map<string, AbortController>()

  return {
    /**
     * Secure origin captured before application scripts execute.
     */
    origin: documentByKit.get(kit)?.origin,
    /**
     * Applies the same per-registration grants to discovery and dispatch.
     * @param access - Main document origin and accepted frame origins.
     * @returns Visible metadata only.
     */
    listTools(access?: FrameAccess) {
      return access
        ? createDocumentClient(kit, access.caller, access.accepted)
            .getVisibleTools()
            .map(item => structuredClone(item))
        : kit.listTools()
    },
    /**
     * Aborts a pending call and ignores IDs that have already settled.
     * @param id - Host-generated invocation ID.
     */
    cancelCall(id: string) {
      callControllers.get(id)?.abort()
    },
    /**
     * Runs one tool and releases its controller on either outcome.
     * @param request - Invocation ID, tool name, JSON input and timeout in milliseconds.
     * @returns A result or a serializable testkit failure for the host.
     * @throws SyntaxError if the supplied input is invalid JSON.
     */
    async callTool(request: {
      id: string
      name: string
      input: string
      access?: FrameAccess
      timeoutMs: number
    }) {
      const { id, name, input, access, timeoutMs } = request
      const controller = new AbortController()

      callControllers.set(id, controller)

      try {
        const client = access
          ? createDocumentClient(kit, access.caller, access.accepted)
          : kit
        const result = await client.callTool(name, JSON.parse(input), {
          timeoutMs,
          signal: controller.signal,
        })

        return {
          result,
        }
      } catch (error) {
        if (!(error instanceof WebMcpTestkitError)) {
          throw error
        }

        const { code, message, issues } = error

        return {
          failure: { code, message, issues },
        }
      } finally {
        callControllers.delete(id)
      }
    },
    /**
     * Disposes the kit and removes the bridge only if it still owns the key.
     */
    dispose() {
      kit.dispose()

      if (Object.getOwnPropertyDescriptor(window, key)?.value === this) {
        Reflect.deleteProperty(window, key)
      }
    },
  }
}

/**
 * Type-only contract shared with the Playwright host.
 */
export type DocumentBridge = ReturnType<typeof createDocumentBridge>

/**
 * Caller identity and accepted providers captured when selecting a frame.
 */
export type FrameAccess = { caller: string; accepted: string[] }

// Each frame owns an isolated registry. Selection happens on the host.
{
  const key = Symbol.for('webmcp-testkit.playwright')

  if (!(key in window)) {
    Object.defineProperty(window, key, {
      configurable: true,
      value: Object.freeze(createDocumentBridge(key)),
    })
  }
}
