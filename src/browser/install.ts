import { documentByKit } from '../core/documents.js'
import { WebMcpTestkitError } from '../core/errors.js'
import type { WebMcpTarget } from '../core/targets/profiles.js'
import { ToolExecutionError } from '../core/targets/protocol.js'
import type { TargetTestkit } from '../core/targets/types.js'
import type { WebMcpSetupOptions, WebMcpTestkit } from '../core/types.js'
import { createRunnerTestkit } from '../runners/shared/createRunnerTestkit.js'
import { observeForms } from './forms.js'

/**
 * Checks every protocol entry before installing a single property.
 * @throws WebMcpTestkitError for missing globals or a preexisting implementation.
 */
function assertAvailable() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'Browser registration requires a window and document',
    )
  }

  if (
    'toolManager' in window
    || 'ToolSource' in window
    || 'ToolExecutionError' in window
    || 'modelContext' in document
  ) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'WebMCP is already installed in this document',
    )
  }
}

/**
 * Installs the registration ports for the current document until disposal.
 * Existing properties, including inherited native APIs, are preserved.
 * @param options - Local registry settings. Ajv is used by default.
 * @returns A kit that owns the installed properties.
 * @throws WebMcpTestkitError for invalid options, missing browser globals or occupied ports.
 * @throws TypeError if a property cannot be defined. Partial installation is rolled back.
 *
 * @example
 *
 * ```typescript
 * import { installWebMcp } from 'webmcp-testkit/browser'
 *
 * const kit = installWebMcp()
 * await kit.toolManager.registerTool({ name: 'count', execute: () => 2 })
 * console.log((await kit.callTool('count')).value) // 2
 * kit.dispose()
 * ```
 */
export function installWebMcp<T extends WebMcpTarget = 'latest'>(
  options?: WebMcpSetupOptions & { target?: T },
): TargetTestkit<T>
export function installWebMcp(options: WebMcpSetupOptions = {}): WebMcpTestkit {
  assertAvailable()
  const settings = { ...options }

  delete settings.origin

  if (window.isSecureContext && /^https?:/u.test(window.origin)) {
    settings.origin = window.origin
  }

  const kit = createRunnerTestkit(settings)
  const targets: [object, string, unknown][] = []

  if (kit.toolManager) {
    targets.push([window, 'toolManager', kit.toolManager])
  }

  if (kit.modelContext) {
    targets.push([document, 'modelContext', kit.modelContext])
  } else {
    targets.push(
      [window, 'ToolSource', documentByKit.get(kit)?.ToolSource],
      [window, 'ToolExecutionError', ToolExecutionError],
    )
  }

  let stopForms: (() => void) | undefined
  const disposeKit = kit.dispose

  /**
   * Releases the registry and removes only properties still owned by this kit.
   */
  kit.dispose = () => {
    stopForms?.()
    disposeKit()

    for (const [target, key, value] of targets) {
      // An application can replace the property while the test is running.
      if (Object.getOwnPropertyDescriptor(target, key)?.value === value) {
        Reflect.deleteProperty(target, key)
      }
    }
  }

  try {
    for (const [target, key, value] of targets) {
      Object.defineProperty(target, key, {
        configurable: true,
        value,
      })
    }

    if ('querySelectorAll' in document) {
      stopForms = observeForms(kit)
    }

    return kit
  } catch (error) {
    kit.dispose()

    throw error
  }
}
