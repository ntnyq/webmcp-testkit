import { setTimeout as delay } from 'node:timers/promises'
import { test as baseTest } from '@playwright/test'
import type { Frame, Page } from '@playwright/test'
import { connectFrame, connectInjectedBackend } from '../browser/injected.js'
import { connectNativeBackend } from '../browser/native.js'
import { WebMcpTestkitError } from '../core/errors.js'
import { isRecord, serializeJson } from '../core/json.js'
import { createManifest } from '../core/manifest.js'
import { assertTimeout, readCallOptions } from '../core/options.js'
import { parseOrigins } from '../core/origins.js'
import { resolveTarget } from '../core/targets/profiles.js'
import type { WebMcpTarget } from '../core/targets/profiles.js'
import type {
  CallToolOptions,
  ToolCallResult,
  ToolMetadata,
  ToolManifest,
} from '../core/types.js'

export { expect } from '@playwright/test'

/**
 * Execution environment selected before page navigation.
 */
export type WebMcpMode = 'injected' | 'native'

/**
 * Main-document operations exposed by the Playwright fixture.
 */
export interface PlaywrightWebMcp extends PlaywrightDocument {
  /**
   * Selects a child frame until document replacement or detachment.
   * @param frame - Child frame belonging to this page.
   * @param options - Additional trusted provider origins.
   * @returns A client scoped to the current frame document.
   *
   * @example
   *
   * ```typescript
   * import { test } from 'webmcp-testkit/playwright'
   *
   * test('child', async ({ page, webmcp }) => {
   *   await page.goto('/shop')
   *   const child = await webmcp.forFrame(page.frame('cart')!)
   *   await child.callTool('count')
   * })
   * ```
   */
  forFrame: (
    frame: Frame,
    options?: { fromOrigins?: readonly string[] },
  ) => Promise<PlaywrightDocument>
}

/**
 * Common operations for the main document and explicitly selected frames.
 */
export interface PlaywrightDocument {
  /**
   * Lists the visible tools in the selected document.
   * @returns Detached metadata sorted by exact tool name.
   * @throws WebMcpTestkitError if the page is closed or native support is missing.
   *
   * @example
   *
   * ```typescript
   * import { test, expect } from 'webmcp-testkit/playwright'
   *
   * test('cart', async ({ page, webmcp }) => {
   *   await page.goto('/cart')
   *   expect(await webmcp.listTools()).toHaveLength(1)
   * })
   * ```
   */
  listTools: () => Promise<readonly ToolMetadata[]>
  /**
   * Waits for registration and returns metadata without invoking the tool.
   * @param name - Exact, case-sensitive tool name.
   * @param options - Optional abort signal and timeout in milliseconds (default 1000).
   * @returns The first matching metadata snapshot observed during polling.
   * @throws WebMcpTestkitError on invalid options, timeout, cancellation or disposal.
   *
   * @example
   *
   * ```typescript
   * import { test, expect } from 'webmcp-testkit/playwright'
   *
   * test('cart', async ({ page, webmcp }) => {
   *   await page.goto('/cart')
   *   expect((await webmcp.waitForTool('count')).name).toBe('count')
   * })
   * ```
   */
  waitForTool: (
    name: string,
    options?: CallToolOptions,
  ) => Promise<ToolMetadata>
  /**
   * Invokes the current registration once with a JSON object.
   * @param name - Exact, case-sensitive tool name.
   * @param input - Value that must serialize to an object. Defaults to an empty object.
   * @param options - Optional abort signal and timeout in milliseconds (default 1000).
   * @returns The serialized tool result and its parsed value.
   * @throws WebMcpTestkitError on invalid input, missing tools, execution failure,
   *   timeout, cancellation or disposal.
   *
   * @example
   *
   * ```typescript
   * import { test, expect } from 'webmcp-testkit/playwright'
   *
   * test('cart', async ({ page, webmcp }) => {
   *   await page.goto('/cart')
   *   expect((await webmcp.callTool('count')).value).toBe(0)
   * })
   * ```
   */
  callTool: (
    name: string,
    input?: unknown,
    options?: CallToolOptions,
  ) => Promise<ToolCallResult>
  /**
   * Exports portable metadata without browser registration IDs.
   * @returns A version 1 manifest of the current main document.
   * @throws WebMcpTestkitError if discovery fails because the page is closed
   *   or native support is unavailable.
   *
   * @example
   *
   * ```typescript
   * import { test, expect } from 'webmcp-testkit/playwright'
   *
   * test('cart', async ({ page, webmcp }) => {
   *   await page.goto('/cart')
   *   expect((await webmcp.exportManifest()).version).toBe(1)
   * })
   * ```
   */
  exportManifest: () => Promise<ToolManifest>
}

/**
 * Bounds one operation, including transport latency, and propagates
 * cancellation to the backend even when the protocol reply is delayed.
 * @param options - Call deadline and caller signal.
 * @param lifetime - Page or document lifetime.
 * @param run - Operation to dispatch once.
 * @returns The operation result if it settles before cancellation.
 * @throws WebMcpTestkitError for invalid options, timeout, abort or disposal.
 */
async function runWithDeadline<T>(
  options: CallToolOptions,
  lifetime: AbortSignal,
  run: (signal: AbortSignal, timeoutMs: number) => Promise<T>,
) {
  const { signal, timeoutMs } = readCallOptions(options, 1000)

  assertTimeout(timeoutMs)
  const controller = new AbortController()
  const stopped = Promise.withResolvers<never>()

  /**
   * Rejects the host wait and forwards the same reason to the backend.
   */
  function cancelOperation() {
    let error: unknown = lifetime.reason

    if (!lifetime.aborted) {
      error =
        signal?.aborted === true
          ? new WebMcpTestkitError('ABORTED', 'Browser operation aborted', {
              cause: signal.reason,
            })
          : new WebMcpTestkitError('TIMED_OUT', 'Browser operation timed out')
    }

    stopped.reject(error)
    controller.abort(error)
  }

  lifetime.throwIfAborted()

  if (signal?.aborted === true) {
    throw new WebMcpTestkitError('ABORTED', 'Browser operation aborted', {
      cause: signal.reason,
    })
  }

  const timer = setTimeout(cancelOperation, timeoutMs)

  signal?.addEventListener('abort', cancelOperation, { once: true })
  lifetime.addEventListener('abort', cancelOperation, { once: true })

  try {
    return await Promise.race([
      stopped.promise,
      run(controller.signal, timeoutMs),
    ])
  } catch (error) {
    // The execution context can disappear before Playwright emits navigation.
    if (
      error instanceof Error
      && /Execution context was destroyed|Target page, context or browser has been closed/u.test(
        error.message,
      )
      && !(error instanceof WebMcpTestkitError)
    ) {
      throw new WebMcpTestkitError('DISPOSED', 'Browser document disposed', {
        cause: error,
      })
    }

    throw error
  } finally {
    clearTimeout(timer)
    lifetime.removeEventListener('abort', cancelOperation)
    signal?.removeEventListener('abort', cancelOperation)
  }
}

/**
 * Shares discovery and execution policy across both page backends.
 * @param backend - Active page integration.
 * @param lifetime - Page or selected child lifetime.
 * @param main - Main frame whose document is selected anew for each operation.
 * @param pending - Calls checked by fixture teardown.
 * @returns The per-test client.
 */
function createPlaywrightClient(
  backend: Awaited<
    ReturnType<
      | typeof connectNativeBackend
      | typeof connectInjectedBackend
      | typeof connectFrame
    >
  >,
  lifetime: AbortSignal,
  pending: Set<Promise<ToolCallResult>>,
  main?: Frame,
): PlaywrightDocument {
  /**
   * Reads the live document after checking its lifetime.
   * @returns Metadata sorted by tool name in code unit order.
   */
  async function listTools() {
    lifetime.throwIfAborted()

    return (await backend.listTools()).toSorted((a, b) =>
      a.name < b.name ? -1 : Number(a.name > b.name),
    )
  }

  return {
    listTools,
    /**
     * Creates a versioned snapshot from the sorted discovery list.
     */
    exportManifest: async () => createManifest(await listTools()),
    /**
     * Polls discovery until the requested tool appears.
     * @param name - Exact registered name.
     * @param options - Cancellation and timeout for this wait.
     * @returns The first matching metadata snapshot.
     */
    waitForTool(name, options = {}) {
      return runInDocument(lifetime, main, options, async signal => {
        /**
         * Retries discovery after an abortable delay when the tool is absent.
         * @returns Metadata for the matching tool.
         */
        async function pollForTool(): Promise<ToolMetadata> {
          const tool = (await listTools()).find(item => item.name === name)

          if (tool) {
            return tool
          }

          // Space discovery reads by 25 ms without replaying tool calls.
          await delay(25, undefined, { signal })

          return pollForTool()
        }

        return pollForTool()
      })
    },
    /**
     * Tracks the invocation until it settles so teardown can detect pending calls.
     * @param name - Exact registered name.
     * @param input - Value to serialize before dispatch.
     * @param options - Cancellation and timeout for this call.
     * @returns The backend result within the host deadline.
     */
    callTool(name, input = {}, options = {}) {
      const call = runInDocument(
        lifetime,
        main,
        options,
        async (signal, timeoutMs) => {
          const json = serializeJson(input)

          if (!isRecord(JSON.parse(json))) {
            throw new WebMcpTestkitError(
              'INVALID_INPUT',
              'Expected a JSON object',
            )
          }

          signal.throwIfAborted()

          return backend.callTool(name, json, signal, timeoutMs)
        },
      )

      pending.add(call)

      // Observe both outcomes so teardown can report an unawaited invocation
      // without producing a second unhandled rejection when it cancels it.
      /**
       * Removes the invocation from teardown tracking after either outcome.
       */
      function removePendingCall() {
        pending.delete(call)
      }

      call.then(removePendingCall, removePendingCall)

      return call
    },
  }
}

/**
 * Pin main-frame work to the document active at dispatch. Child clients
 * already keep one document lifetime for all their operations.
 * @param lifetime - Fixture or child lifetime.
 * @param main - Main frame for page-scoped operations.
 * @param options - Deadline and cancellation settings.
 * @param run - Operation bound to this document.
 * @returns The result before the document or deadline expires.
 */
async function runInDocument<T>(
  lifetime: AbortSignal,
  main: Frame | undefined,
  options: CallToolOptions,
  run: (signal: AbortSignal, timeoutMs: number) => Promise<T>,
) {
  lifetime.throwIfAborted()
  const owner = main && frameLifetime(main, lifetime)

  try {
    return await runWithDeadline(options, owner?.signal ?? lifetime, run)
  } finally {
    owner?.dispose()
  }
}

/**
 * Restricts frame selection to live children of the injected page.
 * @param mode - Fixture backend.
 * @param page - Owning test page.
 * @param frame - Requested child.
 */
function assertChildFrame(mode: WebMcpMode, page: Page, frame: Frame) {
  if (
    mode !== 'injected'
    || frame.page() !== page
    || !frame.parentFrame()
    || frame.isDetached()
  ) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'Expected an injected child frame of this page',
    )
  }
}

/**
 * Invalidates a selected frame without affecting sibling clients.
 * @param frame - Selected document.
 * @param parent - Fixture lifetime.
 * @returns Lifetime shared by the frame client and its handle.
 */
function frameLifetime(frame: Frame, parent: AbortSignal) {
  const controller = new AbortController()
  const signal = AbortSignal.any([parent, controller.signal])
  const page = frame.page()

  const identity = frame.evaluateHandle(() => document).catch(() => undefined)

  // History and hash changes emit framenavigated in the same execution context.
  function checkDocument(changed: Frame) {
    if (changed === frame) {
      identity
        .then(handle => handle?.evaluate(original => original === document))
        .then(current => (current === true ? undefined : invalidate(frame)))
        .catch(() => invalidate(frame))
    }
  }

  function invalidate(changed: Frame) {
    if (changed === frame) {
      controller.abort(
        new WebMcpTestkitError('DISPOSED', 'Frame document disposed'),
      )
    }
  }

  page.on('framenavigated', checkDocument)
  page.on('framedetached', invalidate)
  signal.addEventListener(
    'abort',
    () => {
      page.off('framenavigated', checkDocument)
      identity.then(handle => handle?.dispose()).catch(() => undefined)
      page.off('framedetached', invalidate)
    },
    { once: true },
  )

  return {
    signal,
    dispose: () => controller.abort(),
  }
}

/**
 * Binds one backend to a page until closure or fixture teardown.
 * @param page - Fixture page.
 * @param mode - Selected backend, fixed for this test.
 * @param target - Emulated snapshot or optional native capability requirement.
 * @param use - Playwright test body.
 * @returns A promise that settles after the backend is released.
 * @throws WebMcpTestkitError for an unknown mode or calls pending at teardown.
 */
async function runWebMcpFixture(
  page: Page,
  mode: WebMcpMode,
  target: WebMcpTarget | undefined,
  use: (kit: PlaywrightWebMcp) => Promise<void>,
) {
  if (!['native', 'injected'].includes(mode)) {
    throw new WebMcpTestkitError('INVALID_OPTIONS', 'Unknown WebMCP mode')
  }

  const backend =
    mode === 'native'
      ? await connectNativeBackend(
          page,
          target === undefined ? undefined : resolveTarget(target),
        )
      : await connectInjectedBackend(page, resolveTarget(target))
  const lifetime = new AbortController()
  const pending = new Set<Promise<ToolCallResult>>()

  /**
   * Cancels all document operations on page closure or teardown.
   */
  function abortDocumentOperations() {
    lifetime.abort(
      new WebMcpTestkitError('DISPOSED', 'Browser document disposed'),
    )
  }

  page.on('close', abortDocumentOperations)

  try {
    await use({
      ...createPlaywrightClient(
        backend,
        lifetime.signal,
        pending,
        page.mainFrame(),
      ),
      async forFrame(frame, options = {}) {
        assertChildFrame(mode, page, frame)
        const accepted = parseOrigins(options.fromOrigins)
        const { signal, dispose } = frameLifetime(frame, lifetime.signal)
        const child = await connectFrame(frame, accepted, signal).catch(
          (error: unknown) => {
            dispose()

            throw error
          },
        )

        return createPlaywrightClient(child, signal, pending)
      },
    })

    if (pending.size) {
      throw new WebMcpTestkitError(
        'PENDING_CALLS',
        `${pending.size} pending browser calls`,
      )
    }
  } finally {
    page.off('close', abortDocumentOperations)
    abortDocumentOperations()

    if (!page.isClosed()) {
      await backend.dispose()
    }
  }
}

/**
 * Playwright test with a page-scoped registry. Defaults to injected mode.
 *
 * @example
 *
 * ```typescript
 * import { test, expect } from 'webmcp-testkit/playwright'
 *
 * test('cart', async ({ page, webmcp }) => {
 *   await page.goto('/cart')
 *   await webmcp.waitForTool('count')
 *   expect((await webmcp.callTool('count')).value).toBe(0)
 * })
 * ```
 */
export const test = baseTest.extend<{
  /**
   * Inject this contract or require its native methods. Omit for native auto-detection.
   */
  webmcpTarget: WebMcpTarget | undefined
  /**
   * Backend selected before the fixture connects to the page.
   * @default 'injected'
   */
  webmcpMode: WebMcpMode
  /**
   * Client scoped to the current test page.
   */
  webmcp: PlaywrightWebMcp
}>({
  webmcpTarget: [undefined, { option: true }],
  webmcpMode: ['injected', { option: true }],
  /**
   * Installs the selected backend for the duration of a test.
   * @param fixtures - Page and mode supplied by Playwright.
   * @param use - Runs the test with the page client.
   * @returns A promise that settles after fixture teardown.
   */
  async webmcp({ page, webmcpMode, webmcpTarget }, use) {
    return runWebMcpFixture(page, webmcpMode, webmcpTarget, use)
  },
})
