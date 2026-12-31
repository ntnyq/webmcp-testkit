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
  /**
   * @typedef {{files: {path: string}[]}} PackResult
   */
  const results = /** @type {PackResult[] | Record<string, PackResult>} */ (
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
  // npm 11 returns an array, while npm 12 keys results by package name.
  const packed = Array.isArray(results) ? results[0] : results[manifest.name]

  assert.ok(packed, `Missing npm pack result for ${manifest.name}`)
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
  assert.ok(files.has('dist/browser/inject.iife.js'))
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
  mkdirSync(join(modules, '@playwright'), { recursive: true })
  symlinkSync(
    realpathSync(join(root, 'node_modules/@playwright/test')),
    join(modules, '@playwright/test'),
    'junction',
  )
  symlinkSync(
    realpathSync(join(root, 'node_modules/vitest')),
    join(modules, 'vitest'),
    'junction',
  )
  writeFileSync(
    join(temporary, 'consumer.ts'),
    `
    import { expect } from 'vitest'
    import { installWebMcp } from 'webmcp-testkit/browser'
    import { test as browserTest, type PlaywrightDocument, type PlaywrightWebMcp } from 'webmcp-testkit/playwright'
    const install: () => WebMcpTestkit = installWebMcp
    browserTest.use({ webmcpMode: 'native', webmcpTarget: 'chrome-latest' })
    const chrome = installWebMcp({target: 'chrome-latest'})
    const snapshot: 'chrome-2026-12-24' = chrome.target
    const manager: import('webmcp-testkit').ChromeToolManager = chrome.toolManager
    const ping = { name: 'ping', execute: () => true }
    const options = { signal: new AbortController().signal, exposedToOrigins: ['https://shop.test'], composedUnderAncestorOrigins: ['*'] }
    await manager.registerTool({ ...ping, ...options })
    // @ts-expect-error Chromium accepts a single dictionary.
    await chrome.toolManager.registerTool(ping, options)
    chrome.dispose()
    const oldChrome = installWebMcp({target: 'chrome-2026-12-13'})
    const [handle] = await oldChrome.modelContext.getTools()
    if (handle) await oldChrome.modelContext.executeTool(handle)
    oldChrome.dispose()
    void snapshot
    browserTest('browser consumer', async ({ page, webmcp }) => {
      const client: PlaywrightWebMcp = webmcp
      const frame = page.frame('cart')
      if (frame) {
        const child: PlaywrightDocument = await client.forFrame(frame, { fromOrigins: ['https://cart.test'] })
        await child.listTools()
      }
      const manifest: ToolManifest = await client.exportManifest()
      const result: ToolCallResult = await client.callTool('count')
      void manifest
      void result
    })
    import { createMockTool, createWebMcpTestkit, diffToolManifests, type ToolManifest, type ToolManifestDiff, type ToolManifestChange, type Tool, type ToolSource, type ToolCallResult, type ToolManagerTool, type InlineToolManagerTool, type RegistrarPort, type WebMcpTestkit } from 'webmcp-testkit'
    import { createAjvValidator } from 'webmcp-testkit/ajv'
    import { test, createWebMcpTest, webMcpMatchers, type WebMcpMatchers } from 'webmcp-testkit/vitest'
    const discoveryOnly: WebMcpMatchers = { toHaveTool: webMcpMatchers.toHaveTool }
    expect.extend(discoveryOnly)
    expect.extend(webMcpMatchers)
    const core = createWebMcpTestkit({ validator: createAjvValidator() })
    const latest: 'draft-2026-12-29' = core.target
    const base: ToolManagerTool = ping
    const current: InlineToolManagerTool = { ...base, ...options }
    await core.toolManager.registerTool(current)
    // @ts-expect-error The December 29 draft accepts one dictionary.
    await core.toolManager.registerTool(ping, options)
    const previous = installWebMcp({target: 'draft-2026-12-24'})
    await previous.toolManager.registerTool(base, options)
    await core.registrar.registerTool(base, { signal: options.signal })
    // @ts-expect-error The shared registrar requires separate options even for typed variables.
    await core.registrar.registerTool(current)
    // @ts-expect-error Registration signals belong in the second argument.
    await core.registrar.registerTool({ ...ping, signal: options.signal })
    // @ts-expect-error Flat fixtures also require separate origin grants.
    await core.registrar.registerTool({ ...ping, description: 'Ping', exposedToOrigins: options.exposedToOrigins })
    // @ts-expect-error The December 24 draft requires separate options.
    await previous.toolManager.registerTool({ ...ping, ...options })
    previous.dispose()
    void latest
    const baseline: ToolManifest = core.exportManifest()
    const diff: ToolManifestDiff = diffToolManifests(baseline, core.exportManifest())
    const breaking: ToolManifestChange[] = diff.breaking
    void breaking
    const legacy: RegistrarPort = core.registrar
    await legacy.registerTool({ name: 'legacy', description: 'Flat', execute: () => true })
    const nested: ToolManagerTool = {
      name: 'nested',
      naturalLanguageProperties: {
        description: 'Nested',
        inputSchema: { type: 'object' },
        outputSchema: { type: 'boolean' },
        annotations: { effectHint: 'none', outputTrustHint: 'trusted', audienceHint: 'user' },
      },
      execute: () => true,
    }
    const source: ToolSource = core.createToolSource()
    core.toolManager.waitForToolsUntil(core.toolManager.registerTool(nested))
    await core.waitForToolsReady()
    const tool: Tool = await core.waitForTool('nested')
    const value: unknown = await tool.execute({})
    void value
    void source.tools
    await core.waitForToolRemoval('absent')
    core.dispose()
    test('typed consumer', async ({ webmcp, expect }) => {
      const snapshot: 'draft-2026-12-29' = webmcp.target
      await webmcp.toolManager.registerTool(current)
      // @ts-expect-error Default fixtures require inline options.
      await webmcp.toolManager.registerTool(base, options)
      expect(webmcp.listTools()).not.toHaveTool('missing')
      await webmcp.registrar.registerTool(createMockTool({ name: 'dynamic', description: 'Mock', result: true }))
      expect(webmcp).toHaveToolCount(1)
      expect(webmcp).not.toHaveFailedToolCall('dynamic', 'INVALID_OUTPUT')
      expect(webmcp).toBeIdle()
      const result: ToolCallResult = await webmcp.callTool('dynamic')
      // @ts-expect-error Dynamic tool output cannot be trusted as a string.
      const unsafe: string = result.value
      void unsafe
    })
    createWebMcpTest({ target: 'draft-2026-12-24' })('previous', async ({ webmcp }) => {
      await webmcp.toolManager.registerTool(base, options)
      // @ts-expect-error Historical fixtures require separate options.
      await webmcp.toolManager.registerTool(current)
    })
    declare const target: 'latest' | 'draft-2026-12-24'
    createWebMcpTest({ target })('dynamic', async ({ webmcp }) => {
      if (webmcp.target === 'draft-2026-12-29') {
        await webmcp.toolManager.registerTool(current)
      } else {
        await webmcp.toolManager.registerTool(base, options)
      }
    })
    createWebMcpTest({ timeoutMs: 100, history: { captureInput: true, maxEntries: 10 } }).extend<{ application: string }>({ application: 'ready' })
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
