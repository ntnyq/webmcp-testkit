import { WebMcpTestkitError } from '../core/errors.js'
import { isRecord } from '../core/json.js'
import type {
  TestkitErrorCode,
  ToolMetadata,
  WebMcpTestkit,
} from '../core/types.js'

/**
 * Assertion state shared by the supported expect implementations.
 */
interface MatcherContext {
  /**
   * Whether the assertion uses .not, used only to format failures.
   */
  isNot?: boolean
}

/**
 * Checks for the testkit operations used by the matchers.
 *
 * @param value - Candidate passed to expect.
 * @returns Whether listTools, getCalls and assertIdle are callable.
 */
function isTestkit(value: unknown): value is WebMcpTestkit {
  return (
    isRecord(value)
    && typeof value['listTools'] === 'function'
    && typeof value['getCalls'] === 'function'
    && typeof value['assertIdle'] === 'function'
  )
}

/**
 * Reads tool metadata from a testkit or a discovery snapshot.
 *
 * @param received - Testkit or snapshot returned by listTools().
 * @returns The tool list after checking each entry's name.
 * @throws TypeError if the list is not an array or an entry lacks a string name.
 */
function readToolMetadata(received: unknown): readonly ToolMetadata[] {
  const tools: unknown = isTestkit(received) ? received.listTools() : received

  if (
    !Array.isArray(tools)
    || !tools.every(
      (tool: unknown): tool is ToolMetadata =>
        isRecord(tool) && typeof tool['name'] === 'string',
    )
  ) {
    throw new TypeError(
      'Expected a testkit or metadata from webmcp.listTools()',
    )
  }

  return tools
}

/**
 * Selects calls by tool name from the retained history.
 *
 * @param received - Testkit whose history to read.
 * @param name - Exact, case-sensitive tool name.
 * @returns Matching records in history order, including pending and failed calls.
 * @throws TypeError if the received value is not a testkit.
 */
function getToolCalls(received: unknown, name: string) {
  if (!isTestkit(received)) {
    throw new TypeError('Expected a testkit with getCalls()')
  }

  return received.getCalls().filter(record => record.toolName === name)
}

/**
 * Builds a matcher result. The runner inverts pass for .not.
 *
 * @param context - Runner state used to format negated assertions.
 * @param pass - Outcome of the positive assertion.
 * @param expectation - Verb phrase describing the expected behavior.
 * @param details - Observed values or state for the failure message.
 * @returns The original outcome and a lazy failure message.
 */
function createMatcherResult(
  context: MatcherContext,
  pass: boolean,
  expectation: string,
  details: string,
) {
  const negation = context.isNot === true ? 'not ' : ''

  return {
    pass,
    message: () => `Expected tools ${negation}to ${expectation}; ${details}`,
  }
}

/**
 * Compares nested values recursively, ignoring object key order.
 *
 * @param actual - Observed metadata or captured input.
 * @param expected - Value to match against.
 * @param mode - Partial matching allows extra object keys at any depth.
 *   Exact matching requires the same keys.
 * @returns Whether the values match. Arrays require the same length and
 *   element order in both modes.
 */
function matchesValue(
  actual: unknown,
  expected: unknown,
  mode: 'partial' | 'exact',
): boolean {
  if (actual === expected) {
    return true
  }

  if (Array.isArray(actual) && Array.isArray(expected)) {
    return (
      actual.length === expected.length
      && expected.every((item: unknown, index) =>
        matchesValue(actual[index], item, mode),
      )
    )
  }

  if (!isRecord(actual) || !isRecord(expected)) {
    return false
  }

  const keys = Object.keys(expected)

  return (
    (mode === 'partial' || keys.length === Object.keys(actual).length)
    && keys.every(
      key =>
        Object.hasOwn(actual, key)
        && matchesValue(actual[key], expected[key], mode),
    )
  )
}

/**
 * Checks an exact count.
 *
 * @param context - Runner state used to format negated assertions.
 * @param label - Description of the items being counted.
 * @param actual - Observed number of items.
 * @param expected - Required number of items.
 * @returns A matcher result with both counts for runner diagnostics.
 * @throws TypeError if the expected count is not a non-negative safe integer.
 */
function matchCount(
  context: MatcherContext,
  label: string,
  actual: number,
  expected: number,
) {
  if (!Number.isSafeInteger(expected) || expected < 0) {
    throw new TypeError('Expected a non-negative integer count')
  }

  return {
    ...createMatcherResult(
      context,
      actual === expected,
      `have ${expected} ${label}`,
      `received: ${actual}`,
    ),
    actual,
    expected,
  }
}

/**
 * Discovery, history and idle assertions shared by the expect adapters.
 */
export const toolMatchers = {
  /**
   * Checks for an exact, case-sensitive name in the kit or discovery list.
   *
   * @param received - Testkit or snapshot returned by listTools().
   * @param name - Exact, case-sensitive tool name.
   * @returns A matcher result with the discovered names and requested name.
   * @throws TypeError if the tool list is invalid or an entry lacks a string name.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { createMockTool } from 'webmcp-testkit'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toHaveTool', async ({ webmcp }) => {
   *   await webmcp.registrar.registerTool(createMockTool({
   *     name: 'ping', description: 'Check connectivity', result: 'pong',
   *   }))
   *   expect(webmcp).toHaveTool('ping')
   * })
   * ```
   */
  toHaveTool(this: MatcherContext, received: unknown, name: string) {
    const names = readToolMetadata(received).map(tool => tool.name)

    return {
      ...createMatcherResult(
        this,
        names.includes(name),
        `include ${name}`,
        `discovered: ${names.join(', ') || '(none)'}`,
      ),
      actual: names,
      expected: name,
    }
  },
  /**
   * Counts registered tools in the kit or discovery list.
   *
   * @param received - Testkit or snapshot returned by listTools().
   * @param count - Expected non-negative safe integer.
   * @returns A matcher result comparing the registered and expected counts.
   * @throws TypeError if the tool list is invalid or an entry lacks a string name.
   * @throws TypeError if count is not a non-negative safe integer.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { createMockTool } from 'webmcp-testkit'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toHaveToolCount', async ({ webmcp }) => {
   *   await webmcp.registrar.registerTool(createMockTool({
   *     name: 'ping', description: 'Check connectivity', result: 'pong',
   *   }))
   *   expect(webmcp).toHaveToolCount(1)
   * })
   * ```
   */
  toHaveToolCount(this: MatcherContext, received: unknown, count: number) {
    return matchCount(
      this,
      'registered tools',
      readToolMetadata(received).length,
      count,
    )
  },
  /**
   * Matches nested metadata subsets. Arrays must match in order and length.
   *
   * @param received - Testkit or snapshot returned by listTools().
   * @param name - Exact, case-sensitive tool name.
   * @param expected - Fields to compare on the named tool.
   * @returns A matcher result with the discovered tool or undefined if absent.
   * @throws TypeError if the tool list is invalid or an entry lacks a string name.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { createMockTool } from 'webmcp-testkit'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toHaveToolMatching', async ({ webmcp }) => {
   *   await webmcp.registrar.registerTool(createMockTool({
   *     name: 'ping', description: 'Check connectivity', result: 'pong',
   *   }))
   *   expect(webmcp).toHaveToolMatching('ping', { description: 'Check connectivity' })
   * })
   * ```
   */
  toHaveToolMatching(
    this: MatcherContext,
    received: unknown,
    name: string,
    expected: Partial<ToolMetadata>,
  ) {
    const actual = readToolMetadata(received).find(tool => tool.name === name)

    return {
      ...createMatcherResult(
        this,
        matchesValue(actual, expected, 'partial'),
        `include ${name} matching ${JSON.stringify(expected)}`,
        `received: ${JSON.stringify(actual)}`,
      ),
      actual,
      expected,
    }
  },
  /**
   * Checks for a retained invocation in any state, including pending.
   *
   * @param received - Testkit whose call history to inspect.
   * @param name - Exact, case-sensitive tool name.
   * @returns A passing result if any retained call has this name.
   * @throws TypeError if the received value is not a testkit.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { createMockTool } from 'webmcp-testkit'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toHaveCalledTool', async ({ webmcp }) => {
   *   await webmcp.registrar.registerTool(createMockTool({
   *     name: 'ping', description: 'Check connectivity', result: 'pong',
   *   }))
   *   await webmcp.callTool('ping', { id: 1 })
   *   expect(webmcp).toHaveCalledTool('ping')
   * })
   * ```
   */
  toHaveCalledTool(this: MatcherContext, received: unknown, name: string) {
    const records = getToolCalls(received, name)

    return createMatcherResult(
      this,
      records.length > 0,
      `include a call to ${name}`,
      `calls: ${records.length}`,
    )
  },
  /**
   * Counts retained invocations, including failures and pending calls.
   *
   * @param received - Testkit whose call history to inspect.
   * @param name - Exact, case-sensitive tool name.
   * @param count - Expected non-negative safe integer.
   * @returns A matcher result comparing the retained and expected counts.
   * @throws TypeError if the received value is not a testkit.
   * @throws TypeError if count is not a non-negative safe integer.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { createMockTool } from 'webmcp-testkit'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toHaveCalledToolTimes', async ({ webmcp }) => {
   *   await webmcp.registrar.registerTool(createMockTool({
   *     name: 'ping', description: 'Check connectivity', result: 'pong',
   *   }))
   *   await webmcp.callTool('ping', { id: 1 })
   *   expect(webmcp).toHaveCalledToolTimes('ping', 1)
   * })
   * ```
   */
  toHaveCalledToolTimes(
    this: MatcherContext,
    received: unknown,
    name: string,
    count: number,
  ) {
    return matchCount(
      this,
      `calls to ${name}`,
      getToolCalls(received, name).length,
      count,
    )
  },
  /**
   * Compares complete captured JSON inputs, ignoring object key order.
   *
   * @param received - Testkit whose call history to inspect.
   * @param name - Exact, case-sensitive tool name.
   * @param expected - Input as it appeared before validation.
   * @returns A passing result if any captured input matches exactly.
   * @throws TypeError if the received value is not a testkit.
   * @throws TypeError if the tool has retained calls but no captured inputs,
   *   even when the assertion uses .not.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { createMockTool } from 'webmcp-testkit'
   * import { createWebMcpTest, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   * const test = createWebMcpTest({ history: { captureInput: true } })
   *
   * test('toHaveCalledToolWith', async ({ webmcp }) => {
   *   await webmcp.registrar.registerTool(createMockTool({
   *     name: 'ping', description: 'Check connectivity', result: 'pong',
   *   }))
   *   await webmcp.callTool('ping', { id: 1 })
   *   expect(webmcp).toHaveCalledToolWith('ping', { id: 1 })
   * })
   * ```
   */
  toHaveCalledToolWith(
    this: MatcherContext,
    received: unknown,
    name: string,
    expected: unknown,
  ) {
    const records = getToolCalls(received, name)
    const inputs = records
      .filter(record => 'input' in record)
      .map(record => record.input)

    // Missing evidence must also fail a negated input assertion.
    if (records.length && !inputs.length) {
      throw new TypeError(
        `No captured input for ${name}. Enable history.captureInput and supply serializable input to a registered tool.`,
      )
    }

    return {
      ...createMatcherResult(
        this,
        inputs.some(input => matchesValue(input, expected, 'exact')),
        `include a call to ${name} with matching input`,
        `captured inputs: ${inputs.length}`,
      ),
      actual: inputs,
      expected,
    }
  },
  /**
   * Checks for at least one retained successful invocation.
   *
   * @param received - Testkit whose call history to inspect.
   * @param name - Exact, case-sensitive tool name.
   * @returns A passing result if any retained call succeeded for this tool.
   * @throws TypeError if the received value is not a testkit.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { createMockTool } from 'webmcp-testkit'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toHaveSucceededToolCall', async ({ webmcp }) => {
   *   await webmcp.registrar.registerTool(createMockTool({
   *     name: 'ping', description: 'Check connectivity', result: 'pong',
   *   }))
   *   await webmcp.callTool('ping', { id: 1 })
   *   expect(webmcp).toHaveSucceededToolCall('ping')
   * })
   * ```
   */
  toHaveSucceededToolCall(
    this: MatcherContext,
    received: unknown,
    name: string,
  ) {
    const records = getToolCalls(received, name)

    return createMatcherResult(
      this,
      records.some(record => record.status === 'succeeded'),
      `include a successful call to ${name}`,
      `calls: ${records.length}`,
    )
  },
  /**
   * Checks for a retained failure.
   *
   * @param received - Testkit whose call history to inspect.
   * @param name - Exact, case-sensitive tool name.
   * @param code - Restrict the match to this error code. Omit for any failure.
   * @returns A passing result if any retained failure matches the criteria.
   * @throws TypeError if the received value is not a testkit.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toHaveFailedToolCall', async ({ webmcp }) => {
   *   await expect(webmcp.callTool('missing')).rejects.toMatchObject({
   *     code: 'TOOL_NOT_FOUND',
   *   })
   *   expect(webmcp).toHaveFailedToolCall('missing', 'TOOL_NOT_FOUND')
   * })
   * ```
   */
  toHaveFailedToolCall(
    this: MatcherContext,
    received: unknown,
    name: string,
    code?: TestkitErrorCode,
  ) {
    const failures = getToolCalls(received, name).filter(
      record => record.status === 'failed',
    )

    return createMatcherResult(
      this,
      failures.some(record => code === undefined || record.errorCode === code),
      `include a failed call to ${name} (${code ?? 'any code'})`,
      `errors: ${failures.map(record => record.errorCode).join(', ') || '(none)'}`,
    )
  },
  /**
   * Checks all pending calls, including calls evicted from history.
   *
   * @param received - Testkit whose pending calls to check.
   * @returns A passing result if no calls are pending.
   * @throws TypeError if the received value is not a testkit.
   * @throws Rethrows any assertIdle() error other than PENDING_CALLS.
   *
   * @example
   *
   * ```typescript
   * import { expect } from 'vitest'
   * import { test, webMcpMatchers } from 'webmcp-testkit/vitest'
   *
   * expect.extend(webMcpMatchers)
   *
   * test('toBeIdle', ({ webmcp }) => {
   *   expect(webmcp).toBeIdle()
   * })
   * ```
   */
  toBeIdle(this: MatcherContext, received: unknown) {
    if (!isTestkit(received)) {
      throw new TypeError('Expected a testkit with assertIdle()')
    }

    try {
      received.assertIdle()
    } catch (error) {
      if (
        error instanceof WebMcpTestkitError
        && error.code === 'PENDING_CALLS'
      ) {
        return createMatcherResult(this, false, 'be idle', error.message)
      }

      throw error
    }

    return createMatcherResult(this, true, 'be idle', 'no pending calls')
  },
}

/**
 * Removes the value supplied by expect from each matcher’s argument list.
 */
export type MatcherArgs = {
  [K in keyof typeof toolMatchers]: Parameters<
    (typeof toolMatchers)[K]
  > extends [unknown, ...infer Args]
    ? Args
    : never
}

/**
 * Adds shared assertions alongside each runner’s own toHaveTool signature.
 * @template R - Return type required by the host assertion API.
 */
export type ToolAssertions<R> = {
  [K in Exclude<keyof MatcherArgs, 'toHaveTool'>]: (
    ...args: MatcherArgs[K]
  ) => R
}

/**
 * Keeps registrations that provide only toHaveTool assignable.
 * @template T - Complete matcher set for the host runner.
 */
export type MatcherCollection<T extends { toHaveTool: unknown }> = Pick<
  T,
  'toHaveTool'
>
  & Partial<Omit<T, 'toHaveTool'>>
