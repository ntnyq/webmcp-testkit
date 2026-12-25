import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkEntryImports } from './checkEntryImports.mjs'
import { checkHookRunners } from './checkHookRunners.mjs'
import { checkScopedRunners } from './checkScopedRunners.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const temporary = mkdtempSync(join(tmpdir(), 'webmcp-testkit-'))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

try {
  const [packed] = /** @type {[{files: {path: string}[]}]} */ (
    JSON.parse(
      execFileSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts'], {
        cwd: root,
        encoding: 'utf8',
      }),
    )
  )
  const manifest =
    /** @type {{name: string, exports: Record<string,string | Record<string,string>>}} */ (
      JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    )
  const files = new Set(packed.files.map(file => file.path))

  for (const entry of Object.values(manifest.exports)) {
    for (const path of typeof entry === 'string'
      ? [entry]
      : Object.values(entry)) {
      assert.ok(
        files.has(path.replace(/^\.\//u, '')),
        `Missing packed entry: ${path}`,
      )
    }
  }

  assert.ok(files.has('README.md'))
  assert.ok(files.has('LICENSE'))
  assert.ok(
    ![...files].some(path => /^(?:src|tests|node_modules)\//u.test(path)),
  )

  // Reproduce exactly the packed file list in an isolated consumer.
  const modules = join(temporary, 'node_modules')
  const packageRoot = join(modules, manifest.name)

  for (const path of files) {
    const destination = join(packageRoot, path)

    mkdirSync(dirname(destination), { recursive: true })
    cpSync(join(root, path), destination)
  }

  checkEntryImports(packageRoot, manifest.exports)
  writeFileSync(
    join(temporary, 'package.json'),
    JSON.stringify({ private: true, type: 'module' }),
  )
  symlinkSync(
    realpathSync(join(root, 'node_modules/ajv')),
    join(modules, 'ajv'),
    'junction',
  )
  writeFileSync(
    join(temporary, 'core.mjs'),
    `
    import assert from 'node:assert/strict'
    import { createWebMcpTestkit } from 'webmcp-testkit'
    import { createAjvValidator } from 'webmcp-testkit/ajv'
    const kit = createWebMcpTestkit({ validator: createAjvValidator() })
    try {
      await kit.registrar.registerTool({ name: 'smoke', description: 'Package smoke test', execute: () => ({ ok: true }) })
      assert.deepEqual((await kit.callTool('smoke')).value, { ok: true })
    } finally { kit.dispose() }
  `,
  )
  execFileSync(process.execPath, ['core.mjs'], {
    cwd: temporary,
    stdio: 'pipe',
  })

  checkScopedRunners(root, temporary)
  symlinkSync(
    realpathSync(join(root, 'node_modules/vitest')),
    join(modules, 'vitest'),
    'junction',
  )
  writeFileSync(
    join(temporary, 'consumer.ts'),
    `
    import { expect } from 'vitest'
    import { createWebMcpTestkit, type ToolCallResult, type WebMcpTestkit } from 'webmcp-testkit'
    import { createAjvValidator } from 'webmcp-testkit/ajv'
    import { test, createWebMcpTest, webMcpMatchers } from 'webmcp-testkit/vitest'
    expect.extend(webMcpMatchers)
    const core: WebMcpTestkit = createWebMcpTestkit({ validator: createAjvValidator() })
    core.dispose()
    test('typed consumer', async ({ webmcp, expect }) => {
      expect(webmcp.listTools()).not.toHaveTool('missing')
      const result: ToolCallResult = await webmcp.callTool('dynamic')
      // @ts-expect-error Dynamic tool output cannot be trusted as a string.
      const unsafe: string = result.value
      void unsafe
    })
    createWebMcpTest({ timeoutMs: 100 }).extend<{ application: string }>({ application: 'ready' })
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
      'consumer.ts',
    ],
    { cwd: temporary, encoding: 'utf8' },
  )
  cpSync(
    join(root, 'tests/fixtures/lifecycle.test.ts'),
    join(temporary, 'lifecycle.test.ts'),
  )
  writeFileSync(
    join(temporary, 'vitest.config.mjs'),
    `export default { test: { include: ['lifecycle.test.ts'] } }`,
  )
  const reportPath = join(temporary, 'report.json')
  const lifecycle = spawnSync(
    process.execPath,
    [
      join(root, 'node_modules/vitest/vitest.mjs'),
      'run',
      '--reporter=json',
      '--outputFile',
      reportPath,
    ],
    {
      cwd: temporary,
      encoding: 'utf8',
      timeout: 15_000,
      env: { ...process.env, NO_COLOR: '1' },
    },
  )

  assert.equal(
    lifecycle.status,
    1,
    `Expected teardown failure: ${lifecycle.stdout}\n${lifecycle.stderr}`,
  )
  const report =
    /** @type {{testResults: {assertionResults: {failureMessages: string[]}[]}[], numFailedTests: number}} */ (
      JSON.parse(readFileSync(reportPath, 'utf8'))
    )

  assert.equal(report.numFailedTests, 1)
  assert.equal(
    readFileSync(join(temporary, 'lifecycle-cleaned'), 'utf8'),
    'true',
  )
  const messages = report.testResults
    .flatMap(suite =>
      suite.assertionResults.flatMap(result => result.failureMessages),
    )
    .join('\n')

  assert.match(messages, /still pending: leaked/u)
  assert.doesNotMatch(messages, /Fixture did not/u)
  console.log(
    'Package exports, runner-free core import and Vitest teardown checks passed.',
  )
  checkHookRunners(root, temporary)
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
