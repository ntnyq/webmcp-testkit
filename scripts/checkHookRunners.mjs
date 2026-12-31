import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * Compile both hook adapters against current and historical registration APIs.
 */
const hookTargetChecks = `
    const ping = { name: 'ping', execute: () => true }
    const options = { signal: new AbortController().signal }
    for (const setup of [setupJest, setupMocha]) {
      const current = setup()()
      const latest: 'draft-2026-12-29' = current.target
      current.toolManager.registerTool({ ...ping, ...options })
      // @ts-expect-error Default hooks require inline options.
      current.toolManager.registerTool(ping, options)
      const previous = setup({ target: 'draft-2026-12-24' })()
      previous.toolManager.registerTool(ping, options)
      // @ts-expect-error Historical hooks require separate options.
      previous.toolManager.registerTool({ ...ping, ...options })
    }
`

/**
 * Verifies public adapter types and failure cleanup inside packed consumers.
 * @param {string} root - Repository containing installed runner binaries and fixtures.
 * @param {string} temporary - Isolated consumer containing the packed package files.
 */
export function checkHookRunners(root, temporary) {
  const modules = join(temporary, 'node_modules')

  for (const name of ['jest', '@jest/globals', 'expect', 'mocha']) {
    const destination = join(modules, name)

    mkdirSync(dirname(destination), { recursive: true })
    symlinkSync(
      realpathSync(join(root, 'node_modules', name)),
      destination,
      'junction',
    )
  }

  writeFileSync(
    join(temporary, 'hookTypes.ts'),
    `
    import { expect, test } from '@jest/globals'
    import { setupWebMcp as setupJest, webMcpMatchers } from 'webmcp-testkit/jest'
    import { setupWebMcp as setupMocha } from 'webmcp-testkit/mocha'
    import type { WebMcpTestkit } from 'webmcp-testkit'
    expect.extend(webMcpMatchers)
    const getJest: () => WebMcpTestkit = setupJest({ timeoutMs: 100 })
    const getMocha: () => WebMcpTestkit = setupMocha({ timeoutMs: 100 })
    ${hookTargetChecks}
    test('typed Jest matcher', () => {
      expect(getJest().listTools()).toHaveTool('tool')
      expect(getJest().listTools()).not.toHaveTool('missing')
      const matcher: ReturnType<typeof expect.anything> = expect.toHaveTool('tool')
      matcher.asymmetricMatch(getJest().listTools())
      // @ts-expect-error Tool names must be strings.
      expect(getJest().listTools()).toHaveTool(123)
      // @ts-expect-error Dynamic output remains unknown.
      const result: Promise<string> = getMocha().callTool('tool')
      void result
    })
  `,
  )
  execFileSync(
    process.execPath,
    [
      join(root, 'node_modules/typescript/bin/tsc'),
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--module',
      'nodenext',
      '--target',
      'es2024',
      'hookTypes.ts',
    ],
    { cwd: temporary, encoding: 'utf8' },
  )

  for (const runner of ['jest', 'mocha']) {
    checkLifecycle(root, temporary, runner)
  }
}

/**
 * @param {string} root
 * @param {string} temporary
 * @param {string} runner
 */
function checkLifecycle(root, temporary, runner) {
  const directory = join(temporary, runner)

  mkdirSync(directory)
  cpSync(
    join(root, 'tests/fixtures/hookLifecycle.mjs'),
    join(directory, 'hookLifecycle.mjs'),
  )
  const imports =
    runner === 'jest'
      ? `import { describe, test, afterAll } from '@jest/globals'`
      : `import { describe, it, after as afterAll } from 'mocha'\nconst test = (name, callback, timeout) => it(name, callback).timeout(timeout)`

  writeFileSync(
    join(directory, 'lifecycle.test.mjs'),
    `
      ${imports}
      import { setupWebMcp } from 'webmcp-testkit/${runner}'
      import { verifyHookLifecycle } from './hookLifecycle.mjs'
      verifyHookLifecycle({ describe, test, afterAll, setupWebMcp })
    `,
  )
  const reportPath = join(directory, 'report.json')
  const args = runnerArgs(root, directory, runner, reportPath)
  const execution = spawnSync(process.execPath, args, {
    cwd: directory,
    encoding: 'utf8',
    timeout: 15_000,
    env: { ...process.env, NO_COLOR: '1' },
  })

  assert.ok(
    execution.status > 0,
    `Expected ${runner} failures: ${execution.stdout}\n${execution.stderr}`,
  )
  assert.equal(readFileSync(join(directory, 'hooks-cleaned'), 'utf8'), 'true')
  const report =
    /** @type {{testResults: {assertionResults: {failureMessages: string[]}[]}[]} | {failures: {err: {message: string}}[]}} */ (
      JSON.parse(readFileSync(reportPath, 'utf8'))
    )
  const failures =
    'testResults' in report
      ? report.testResults
          .flatMap(suite =>
            suite.assertionResults.flatMap(result => result.failureMessages),
          )
          .join('\n')
      : report.failures.map(failure => failure.err.message).join('\n')

  assert.match(failures, /still pending: unfinished/u)
  assert.match(failures, /intentional assertion failure/u)
  assert.match(failures, /timeout|timed out/iu)
  console.log(
    `${runner}: public types, pending-call failure, assertion failure and runner-timeout cleanup passed.`,
  )
}

/**
 * @param {string} root
 * @param {string} directory
 * @param {string} runner
 * @param {string} reportPath
 */
function runnerArgs(root, directory, runner, reportPath) {
  if (runner === 'jest') {
    writeFileSync(
      join(directory, 'jest.config.mjs'),
      `export default { injectGlobals: false, transform: {}, testMatch: ['**/lifecycle.test.mjs'] }`,
    )

    return [
      '--experimental-vm-modules',
      join(root, 'node_modules/jest/bin/jest.js'),
      '--config',
      'jest.config.mjs',
      '--runInBand',
      '--json',
      '--outputFile',
      reportPath,
    ]
  }

  return [
    join(root, 'node_modules/mocha/bin/mocha.js'),
    'lifecycle.test.mjs',
    '--reporter',
    'json',
    '--reporter-option',
    `output=${reportPath}`,
  ]
}
