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
 * @param {string} root
 * @param {string} temporary
 */
export function checkScopedRunners(root, temporary) {
  for (const [runner, dependency] of Object.entries({
    node: '@types/node',
    bun: '@types/bun',
    rstest: '@rstest/core',
  })) {
    const cwd = join(temporary, runner)
    const modules = join(cwd, 'node_modules')

    mkdirSync(dirname(join(modules, dependency)), { recursive: true })
    symlinkSync(
      realpathSync(join(root, 'node_modules', dependency)),
      join(modules, dependency),
      'junction',
    )
    cpSync(
      join(temporary, 'node_modules/webmcp-testkit'),
      join(modules, 'webmcp-testkit'),
      { recursive: true },
    )
    writeConsumer(cwd, runner)
    execFileSync(
      process.execPath,
      [
        join(root, 'node_modules/typescript/bin/tsc'),
        ...(runner !== 'rstest' ? ['--types', runner] : []),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--module',
        'nodenext',
        '--target',
        'es2024',
        'consumer.ts',
      ],
      { cwd, stdio: 'inherit' },
    )

    cpSync(
      join(root, 'tests/fixtures/scopedLifecycle.mjs'),
      join(cwd, 'scopedLifecycle.mjs'),
    )
    runLifecycle(root, cwd, runner)
  }
}

/**
 * @param {string} root
 * @param {string} cwd
 * @param {string} runner
 */
function runLifecycle(root, cwd, runner) {
  const bun = runner === 'bun'
  let args = [join(root, 'node_modules/@rstest/core/bin/rstest.js'), 'run']

  if (runner === 'node') {
    args = ['--test', 'scope.test.mjs']
  }

  if (bun) {
    args = ['test', './scope.test.mjs']
  }

  const result = spawnSync(bun ? 'bun' : process.execPath, args, {
    cwd,
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, NO_COLOR: '1' },
  })

  if (result.error) {
    throw result.error
  }

  const output = result.stdout + result.stderr

  assert.equal(result.status, 1, output)
  assert.match(output, /still pending: unfinished/u)
  assert.match(output, /intentional assertion failure/u)
  assert.match(output, /timed out|timeout of|timeout after/iu)
  assert.equal(readFileSync(join(cwd, 'scopes-cleaned'), 'utf8'), 'true')
  console.log(`${runner}: consumer types and failure cleanup passed.`)
}

/**
 * @param {boolean} node - Whether setup runs inside a Node.js test.
 * @param {string} context - Callback parameter for the host test context.
 * @returns {string} Type checks for the December 24 registration signature.
 */
function previousTargetCheck(node, context) {
  return `
      const ping = { name: 'ping', execute: () => true }
      const options = { signal: new AbortController().signal }
      ${node ? 'test' : "createWebMcpTest({ target: 'draft-2026-12-24' })"}('previous', async (${context}) => {
        const previous = ${node ? "setupWebMcp(t, { target: 'draft-2026-12-24' })" : 'webmcp'}
        await previous.toolManager.registerTool(ping, options)
        // @ts-expect-error Historical fixtures require separate options.
        await previous.toolManager.registerTool({ ...ping, ...options })
      })
  `
}

/**
 * @param {string} cwd
 * @param {string} runner
 */
function writeConsumer(cwd, runner) {
  const node = runner === 'node'
  const bun = runner === 'bun'
  const host = bun ? 'bun:test' : '@rstest/core'

  const imports = node
    ? `
      import { test, after as afterAll } from 'node:test'
      import { setupWebMcp } from 'webmcp-testkit/node'
    `
    : `
      import { expect, afterAll } from '${host}'
      import { createWebMcpTest, webMcpMatchers } from 'webmcp-testkit/${runner}'
      expect.extend(webMcpMatchers)
      const test = createWebMcpTest({ timeoutMs: 5000 })
    `
  const context = node ? 't' : '{ webmcp }'
  const kit = node ? 'setupWebMcp(t, { timeoutMs: 5000 })' : 'webmcp'

  writeFileSync(
    join(cwd, 'consumer.ts'),
    `
      ${imports}
      ${previousTargetCheck(node, context)}
      test('typed consumer', async (${context}) => {
        const kit = ${kit}
        const latest: 'draft-2026-12-29' = kit.target
        await kit.toolManager.registerTool({ ...ping, ...options })
        // @ts-expect-error Default fixtures require inline options.
        await kit.toolManager.registerTool(ping, options)
        ${
          node
            ? ''
            : `
          expect(kit.listTools()).not.toHaveTool('missing')
          // @ts-expect-error Tool names must be strings.
          expect(kit.listTools()).toHaveTool(42)
        `
        }
        // @ts-expect-error Dynamic tool output remains unknown.
        const value: string = (await kit.callTool('dynamic')).value
        void value
      })
    `,
  )
  writeFileSync(
    join(cwd, 'scope.test.mjs'),
    `
      ${imports}
      import { exercise, verifyCleanup } from './scopedLifecycle.mjs'
      for (const scenario of ['pending', 'failure', 'timeout']) {
        test(scenario, { timeout: 200 }, async (${context}) => {
          await exercise(${kit}, scenario)
        })
      }
      afterAll(verifyCleanup)
    `,
  )
}
