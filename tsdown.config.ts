import { defineConfig } from 'tsdown'

export default defineConfig([
  {
    clean: true,
    deps: {
      neverBundle: ['bun:test', /^node:/u],
    },
    dts: true,
    entry: {
      ajv: 'src/validators/ajv.ts',
      browser: 'src/browser/install.ts',
      bun: 'src/runners/bun.ts',
      index: 'src/index.ts',
      jest: 'src/runners/jest.ts',
      mocha: 'src/runners/mocha.ts',
      node: 'src/runners/node.ts',
      playwright: 'src/runners/playwright.ts',
      rstest: 'src/runners/rstest.ts',
      vitest: 'src/runners/vitest.ts',
    },
    platform: 'neutral',
    target: 'es2024',
  },
  {
    deps: {
      alwaysBundle: [/.*/u],
      onlyBundle: [
        'ajv',
        'fast-deep-equal',
        'json-schema-traverse',
        'fast-uri',
      ],
    },
    dts: false,
    entry: { inject: 'src/browser/inject.ts' },
    format: 'iife',
    minify: true,
    outDir: 'dist/browser',
    platform: 'browser',
    target: 'es2024',
  },
])
