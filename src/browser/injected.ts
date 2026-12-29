import { readFileSync } from 'node:fs'
import type { Frame, JSHandle, Page } from '@playwright/test'
import { WebMcpTestkitError } from '../core/errors.js'
import type { WebMcpSnapshot } from '../core/targets/profiles.js'
import type { DocumentBridge, FrameAccess } from './inject.js'

/**
 * Resolves the bridge in the current main world. Playwright serializes this
 * function independently, so it must have no module-level dependencies.
 * @returns The bridge installed in this document.
 * @throws Error when the initialization script has not installed a bridge.
 */
function getDocumentBridge(): DocumentBridge {
  const key: unique symbol = Symbol.for('webmcp-testkit.playwright')
  const target: Window & { [key]?: DocumentBridge } = window
  const state = target[key]

  if (!state) {
    throw new Error('WebMCP injection unavailable in this document')
  }

  return state
}

/**
 * Pins cancellation and execution to the same document via a JSHandle.
 * @param page - Injected page.
 * @param request - JSON input and page-side deadline.
 * @param signal - Host cancellation and teardown.
 * @returns The detached result of the page invocation.
 * @throws WebMcpTestkitError with the code and issues reported by the page.
 * @throws The signal reason if cancellation precedes dispatch.
 */
async function invokeInjectedTool(
  page: Page | JSHandle<DocumentBridge>,
  request: {
    access?: FrameAccess
    name: string
    input: string
    timeoutMs: number
  },
  signal: AbortSignal,
) {
  const handle =
    'mainFrame' in page ? await page.evaluateHandle(getDocumentBridge) : page
  const id = crypto.randomUUID()

  /**
   * Forwards cancellation to the original document if it is still available.
   */
  function onCallAbort() {
    handle
      .evaluate((state, key) => state.cancelCall(key), id)
      .catch(() => undefined)
  }

  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', onCallAbort, { once: true })
    const response = await handle.evaluate(
      (state, args) => state.callTool(args),
      {
        id,
        ...request,
      },
    )

    if (response.failure) {
      const { code, message, issues } = response.failure

      throw new WebMcpTestkitError(code, message, { issues })
    }

    return response.result
  } finally {
    signal.removeEventListener('abort', onCallAbort)

    if (handle !== page) {
      await handle.dispose()
    }
  }
}

/**
 * Installs the same bundle now and before scripts in subsequent documents.
 * @param page - Page owned by the fixture.
 * @param target - Resolved snapshot for the initial page and subsequent documents.
 * @returns A backend whose disposal also removes the initialization script.
 * @throws Error if the bundle cannot be read or installed.
 */
export async function connectInjectedBackend(
  page: Page,
  target: WebMcpSnapshot,
) {
  const bundle = readFileSync(
    new URL('./browser/inject.iife.js', import.meta.url),
    'utf8',
  )
  // Keep the resolved snapshot local to each document's init script.
  const content = `((webmcpSnapshot)=>{
${bundle}
})(${JSON.stringify(target)})`
  const script = await page.addInitScript({ content })

  try {
    await page.evaluate(content)
  } catch (error) {
    await script.dispose()

    throw error
  }

  return {
    /**
     * Reads the active document on each request.
     * @returns Detached metadata from the current page bridge.
     */
    async listTools() {
      const handle = await page.evaluateHandle(getDocumentBridge)

      try {
        return await handle.evaluate(state => state.listTools())
      } finally {
        await handle.dispose()
      }
    },
    /**
     * Dispatches one call to the injected kit.
     * @param name - Exact registered tool name.
     * @param input - Serialized JSON object.
     * @param signal - Host cancellation signal.
     * @param timeoutMs - Page execution timeout in milliseconds.
     * @returns The serialized result and its parsed value.
     */
    callTool(
      name: string,
      input: string,
      signal: AbortSignal,
      timeoutMs: number,
    ) {
      return invokeInjectedTool(page, { name, input, timeoutMs }, signal)
    },
    /**
     * Removes the initialization script and disposes the current bridge.
     * @returns A promise that settles after the page handle is released.
     */
    async dispose() {
      await script.dispose()

      if (!page.isClosed()) {
        await Promise.all(
          page.frames().map(async frame => {
            const handle = await frame
              .evaluateHandle(getDocumentBridge)
              .catch(() => undefined)

            try {
              await handle?.evaluate(state => state.dispose())
            } finally {
              await handle?.dispose()
            }
          }),
        )
      }
    },
  }
}

/**
 * Checks the bridge origin against the URL reported by Playwright. Blank and
 * srcdoc frames inherit an origin, while sandboxed documents may be opaque.
 * @param frame - Document selected by the host.
 * @param origin - Secure origin captured by the initialization script.
 * @returns Whether the host and the document agree on a usable origin.
 */
function matchesOrigin(
  frame: Frame,
  origin: string | undefined,
): origin is string {
  if (origin === undefined) {
    return false
  }

  const url = new URL(frame.url())

  if (url.protocol === 'about:' && ['blank', 'srcdoc'].includes(url.pathname)) {
    const parent = frame.parentFrame()

    return parent !== null && matchesOrigin(parent, origin)
  }

  return url.origin === origin
}

/**
 * Pins a frame to its current execution context. Check both document origins
 * before transmitting any arguments to the selected frame.
 * @param frame - Child of the test page.
 * @param accepted - Validated provider origins.
 * @param lifetime - Ends on navigation, detachment or fixture disposal.
 * @returns A backend bound to the selected document.
 */
export async function connectFrame(
  frame: Frame,
  accepted: string[],
  lifetime: AbortSignal,
) {
  const main = await frame.page().evaluateHandle(getDocumentBridge)
  const caller = await main
    .evaluate(state => state.origin)
    .finally(() => main.dispose())
  const handle = await frame.evaluateHandle(getDocumentBridge)
  const release = () => {
    handle.dispose().catch(() => undefined)
  }

  lifetime.addEventListener('abort', release, { once: true })

  try {
    const origin = await handle.evaluate(state => state.origin)

    lifetime.throwIfAborted()

    if (
      !matchesOrigin(frame.page().mainFrame(), caller)
      || !matchesOrigin(frame, origin)
      || (caller !== origin && !accepted.includes(origin))
    ) {
      throw new WebMcpTestkitError(
        'INVALID_OPTIONS',
        'Frame origin not accepted',
      )
    }

    const access = { caller, accepted }

    return {
      listTools() {
        return handle.evaluate(
          (state, policy) => state.listTools(policy),
          access,
        )
      },
      callTool(
        name: string,
        input: string,
        signal: AbortSignal,
        timeoutMs: number,
      ) {
        return invokeInjectedTool(
          handle,
          { access, name, input, timeoutMs },
          signal,
        )
      },
    }
  } catch (error) {
    lifetime.removeEventListener('abort', release)
    await handle.dispose()

    throw error
  }
}
