import type { CDPSession, Page } from '@playwright/test'
import { WebMcpTestkitError } from '../core/errors.js'
import { serializeJson } from '../core/json.js'
import { PROFILES } from '../core/targets/profiles.js'
import type { WebMcpSnapshot } from '../core/targets/profiles.js'
import type { ToolCallResult, ToolMetadata } from '../core/types.js'

/**
 * Registration identity and portable metadata for one main-frame tool.
 */
interface NativeRegistration {
  /**
   * Frame owning the registration.
   */
  frameId: string
  /**
   * Opaque CDP identifier used to invoke this registration.
   */
  toolId: string
  /**
   * Portable discovery fields without protocol identifiers.
   */
  metadata: ToolMetadata
}

/**
 * Tracks the enabled CDP target, discarding the old document on navigation.
 * @param session - Private session attached to the fixture page.
 * @returns Current main-frame registrations indexed by opaque ID.
 * @throws Error if the session cannot enable Page or WebMCP discovery.
 */
async function trackNativeTools(session: CDPSession) {
  const tools = new Map<string, NativeRegistration>()

  await session.send('Page.enable')
  const { frameTree } = await session.send('Page.getFrameTree')
  let mainFrameId = frameTree.frame.id

  session.on('Page.frameNavigated', ({ frame }) => {
    if (frame.parentId === undefined) {
      mainFrameId = frame.id
      tools.clear()
    }
  })
  session.on('WebMCP.toolsRemoved', event => {
    for (const { toolId } of event.tools) {
      tools.delete(toolId)
    }
  })
  session.on('WebMCP.toolsAdded', event => {
    for (const {
      frameId,
      toolId,
      name,
      description,
      inputSchema,
      outputSchema,
      annotations,
    } of event.tools) {
      if (frameId !== mainFrameId) {
        continue
      }

      const metadata: ToolMetadata = { name, description }

      if (inputSchema) {
        metadata.inputSchema = inputSchema
      }

      if (outputSchema) {
        metadata.outputSchema = outputSchema
      }

      if (annotations) {
        metadata.annotations = {
          ...(annotations.debugging !== undefined && {
            debugging: annotations.debugging,
          }),
          ...(annotations.readOnly !== undefined && {
            readOnlyHint: annotations.readOnly,
          }),
          ...(annotations.untrustedContent !== undefined && {
            untrustedContentHint: annotations.untrustedContent,
          }),
          ...(annotations.consequential !== undefined && {
            consequentialHint: annotations.consequential,
          }),
        }
      }

      tools.set(toolId, { frameId, toolId, metadata })
    }
  })
  // Enabling publishes registrations that predate the session.
  await session.send('WebMCP.enable')

  return tools
}

/**
 * Correlates a response with one invocation. CDP returns the ID before events.
 * @param session - Enabled target session.
 * @param registration - Exact identity captured before dispatch.
 * @param input - JSON object encoded by the caller.
 * @param signal - Cancellation shared with the host deadline and teardown.
 * @returns The browser output without parsing string results a second time.
 * @throws WebMcpTestkitError on session closure, tool failure or invalid output.
 * @throws The signal reason when the host cancels the invocation.
 */
async function invokeNativeTool(
  session: CDPSession,
  { toolId, frameId }: NativeRegistration,
  input: string,
  signal: AbortSignal,
) {
  const result = Promise.withResolvers<ToolCallResult>()
  const { invocationId } = await session.send('WebMCP.invokeTool', {
    frameId,
    toolId,
    // CDP declares string values but accepts the validated JSON object verbatim.
    // oxlint-disable-next-line typescript/no-unsafe-assignment
    input: JSON.parse(input),
  })

  /**
   * Rejects locally even if the browser no longer accepts cancellation.
   */
  function onInvocationAbort() {
    session
      .send('WebMCP.cancelInvocation', { invocationId })
      .catch(() => undefined)
    result.reject(signal.reason)
  }

  /**
   * Rejects the pending invocation when its CDP session closes.
   */
  function onSessionClose() {
    result.reject(new WebMcpTestkitError('DISPOSED', 'CDP session closed'))
  }

  /**
   * Settles only the invocation identified by this response.
   * @param event - Completion, cancellation or failure from the shared session.
   */
  function onToolResponse(
    event: Parameters<
      Parameters<typeof session.on<'WebMCP.toolResponded'>>[1]
    >[0],
  ) {
    if (event.invocationId !== invocationId) {
      return
    }

    if (event.status === 'Completed') {
      const value: unknown = event.output

      try {
        result.resolve({ value, serialized: serializeJson(value) })
      } catch (error) {
        result.reject(error)
      }
    } else {
      result.reject(
        new WebMcpTestkitError(
          event.status === 'Canceled' ? 'ABORTED' : 'EXECUTION_FAILED',
          event.errorText ?? event.status,
        ),
      )
    }
  }

  session.on('WebMCP.toolResponded', onToolResponse)
  session.on('close', onSessionClose)
  signal.addEventListener('abort', onInvocationAbort, { once: true })

  if (signal.aborted) {
    onInvocationAbort()
  }

  try {
    return await result.promise
  } finally {
    session.off('WebMCP.toolResponded', onToolResponse)
    session.off('close', onSessionClose)
    signal.removeEventListener('abort', onInvocationAbort)
  }
}

/**
 * CDP can enable the domain even when the page has no registration API.
 * @param target - Explicit contract to probe, omitted for auto-detection.
 * @param page - Current main document, excluding the initial blank page.
 * @throws WebMcpTestkitError if neither native registration port is exposed.
 */
async function assertNativeWebMcpAvailable(
  page: Page,
  target?: WebMcpSnapshot,
) {
  if (page.url() === 'about:blank') {
    return
  }

  const missing = await page.evaluate(profile => {
    const manager =
      (window as Window & { toolManager?: Record<string, unknown> }).toolManager
      ?? {}
    const context =
      (document as Document & { modelContext?: Record<string, unknown> })
        .modelContext ?? {}

    if (!profile) {
      const available = [manager, context].some(
        receiver => typeof receiver['registerTool'] === 'function',
      )

      return available ? undefined : 'registration API'
    }

    const receiver = profile.registration === 'modelContext' ? context : manager
    const tool = (
      window as Window & { Tool?: { prototype: { execute?: unknown } } }
    ).Tool
    const methods: [string, unknown][] = [
      [`${profile.registration}.registerTool`, receiver['registerTool']],
      [
        `${profile.registration}.waitForToolsUntil`,
        receiver['waitForToolsUntil'],
      ],
      profile.discovery === 'modelContext'
        ? ['document.modelContext.getTools', context['getTools']]
        : ['window.ToolSource', Reflect.get(window, 'ToolSource')],
      profile.execution === 'modelContext'
        ? ['document.modelContext.executeTool', context['executeTool']]
        : ['Tool.prototype.execute', tool?.prototype.execute],
    ]

    return methods.find(([, method]) => typeof method !== 'function')?.[0]
  }, target && PROFILES[target])

  if (missing !== undefined) {
    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      `Native WebMCP${target ? ` (${target})` : ''} is missing ${missing}. Use a secure context and enable experimental web platform features in Chromium.`,
    )
  }
}

/**
 * Opens a dedicated Chromium session without changing page globals.
 * @param page - Playwright page under test.
 * @param target - Optional contract checked on each document operation.
 * @returns A main-frame backend with no fallback or automatic retries.
 * @throws WebMcpTestkitError if Chromium or the WebMCP domain is unavailable.
 */
export async function connectNativeBackend(
  page: Page,
  target?: WebMcpSnapshot,
) {
  const session = await page
    .context()
    .newCDPSession(page)
    .catch((cause: unknown) => {
      throw new WebMcpTestkitError(
        'INVALID_OPTIONS',
        'Native mode requires Chromium',
        { cause },
      )
    })

  try {
    const tools = await trackNativeTools(session)

    return {
      /**
       * Reads registrations observed by this session.
       * @returns Detached metadata for the main frame.
       * @throws WebMcpTestkitError if native registration is unavailable.
       */
      async listTools() {
        if (target || !tools.size) {
          await assertNativeWebMcpAvailable(page, target)
        }

        return Array.from(tools.values(), ({ metadata }) =>
          structuredClone(metadata),
        )
      },
      /**
       * Resolves a tool name to its current CDP registration.
       * @param name - Exact registered tool name.
       * @param input - Serialized JSON object.
       * @param signal - Host deadline and cancellation signal.
       * @returns The browser result and its JSON representation.
       * @throws WebMcpTestkitError if the tool is absent or tool IDs are unsupported.
       */
      async callTool(name: string, input: string, signal: AbortSignal) {
        if (target) {
          await assertNativeWebMcpAvailable(page, target)
        }

        const tool = [...tools.values()].find(
          item => item.metadata.name === name,
        )

        if (!tool) {
          if (!target) {
            await assertNativeWebMcpAvailable(page, target)
          }

          throw new WebMcpTestkitError(
            'TOOL_NOT_FOUND',
            `Unknown tool: ${name}`,
          )
        }

        // Older CDP revisions only support name-based invocation.
        if (!tool.toolId) {
          throw new WebMcpTestkitError(
            'INVALID_OPTIONS',
            'The browser must support WebMCP tool IDs',
          )
        }

        return invokeNativeTool(session, tool, input, signal)
      },
      /**
       * Detaches the dedicated CDP session and releases its event listeners.
       */
      dispose: () => session.detach(),
    }
  } catch (error) {
    await session.detach().catch(() => undefined)

    throw new WebMcpTestkitError(
      'INVALID_OPTIONS',
      'Chromium WebMCP CDP support is required',
      { cause: error },
    )
  }
}
