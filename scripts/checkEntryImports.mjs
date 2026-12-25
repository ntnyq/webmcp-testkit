import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ajv = 'ajv/dist/2020.js'

/**
 * Check both graphs before installing dependencies in the packed consumer.
 * @param {string} packageRoot
 * @param {Record<string, unknown>} exportsMap
 */
export function checkEntryImports(packageRoot, exportsMap) {
  const dist = join(packageRoot, 'dist')

  /** @type {[string, string[], string[]][]} */
  const entries = [
    ['index', [], []],
    ['ajv', [ajv], []],
    ['browser', [ajv], []],
    [
      'playwright',
      ['@playwright/test', 'node:fs', 'node:timers/promises'],
      ['@playwright/test'],
    ],
    ['node', [ajv], ['node:test']],
    ['bun', [ajv, 'bun:test'], ['bun:test']],
    ['rstest', [ajv, '@rstest/core'], ['@rstest/core']],
    ['vitest', [ajv, 'vitest'], ['vitest']],
    ['jest', [ajv, '@jest/globals'], ['expect']],
    ['mocha', [ajv, 'mocha'], []],
  ]

  for (const [name, runtime, types] of entries) {
    const subpath = name === 'index' ? '.' : `./${name}`
    const js = join(dist, `${name}.js`)
    const dts = join(dist, `${name}.d.ts`)

    assert.deepEqual(exportsMap[subpath], {
      types: `./dist/${name}.d.ts`,
      default: `./dist/${name}.js`,
    })
    assert.deepEqual(externalImports(js), new Set(runtime), js)
    assert.deepEqual(externalImports(dts), new Set(types), dts)
  }
}

/**
 * Follow tsdown's relative imports and re-exports through shared chunks.
 * @param {string} entry
 */
function externalImports(entry) {
  const files = new Set([entry])
  const external = new Set()
  const declarations = entry.endsWith('.d.ts')

  for (const file of files) {
    // Generated JSDoc examples can contain literal imports.
    const source = readFileSync(file, 'utf8').replace(
      /\/\*\*[\s\S]*?\*\//gu,
      ' ',
    )
    const imports = source.matchAll(
      /\b(?:from\s+|import\s*\(?\s*|declare module\s+)['"]([^'"]+)['"]/gu,
    )

    for (const match of imports) {
      const specifier = match[1]

      if (specifier.startsWith('.')) {
        const path = declarations
          ? specifier.replace(/\.js$/u, '.d.ts')
          : specifier

        files.add(join(dirname(file), path))
      } else {
        external.add(specifier)
      }
    }
  }

  return external
}
