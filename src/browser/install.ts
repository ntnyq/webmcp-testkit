import { WebMcpTestkitError } from '../core/errors.js'
import type { WebMcpSetupOptions, WebMcpTestkit } from '../core/types.js'
import { createRunnerTestkit } from '../runners/shared/createRunnerTestkit.js'
import { observeForms } from './forms.js'

/**
 * Installs the registration ports for the current document until disposal.
 * Existing properties, including inherited native APIs, are preserved.
 * @param options - Local registry settings. Ajv is used by default.
 * @returns A kit that owns both installed properties.
 * @throws WebMcpTestkitError for invalid options, missing browser globals or occupied ports.
 * @throws TypeError if a property cannot be defined. Partial installation is rolled back.
 *
 * @example
 *
 * ```typescript
 * import { installWebMcp } from 'webmcp-testkit/browser'
 *
 * const kit = installWebMcp()
 * await kit.toolManager.registerTool({ name: 'count', description: 'Count', execute: () => 2 })
 * console.log((await kit.callTool('count')).value) // 2
 * kit.dispose()
 * ```
 */
export function installWebMcp(options: WebMcpSetupOptions = {}): WebMcpTestkit {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'Browser registration requires a window and navigator',
    )
  }

  const targets = [
    [window, 'toolManager'],
    [navigator, 'modelContext'],
  ] as const

  if (targets.some(([target, key]) => key in target)) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'WebMCP is already installed in this document',
    )
  }

  const settings = { ...options }

  delete settings.origin

  if (window.isSecureContext && /^https?:/u.test(window.origin)) {
    settings.origin = window.origin
  }

  const kit = createRunnerTestkit(settings)
  let stopForms: (() => void) | undefined
  const disposeKit = kit.dispose

  /**
   * Releases the registry and removes only properties still owned by this kit.
   */
  kit.dispose = () => {
    stopForms?.()
    disposeKit()

    for (const [target, key] of targets) {
      // An application can replace the property while the test is running.
      if (
        Object.getOwnPropertyDescriptor(target, key)?.value === kit.toolManager
      ) {
        Reflect.deleteProperty(target, key)
      }
    }
  }

  try {
    for (const [target, key] of targets) {
      Object.defineProperty(target, key, {
        configurable: true,
        value: kit.toolManager,
      })
    }

    if (typeof document !== 'undefined') {
      stopForms = observeForms(kit)
    }

    return kit
  } catch (error) {
    kit.dispose()

    throw error
  }
}
