import { defineConfig } from 'tsdown'

export default defineConfig({
  clean: true,
  deps: { neverBundle: ['bun:test'] },
  dts: true,
  entry: {
    ajv: 'src/validators/ajv.ts',
    bun: 'src/runners/bun.ts',
    index: 'src/index.ts',
    jest: 'src/runners/jest.ts',
    mocha: 'src/runners/mocha.ts',
    node: 'src/runners/node.ts',
    rstest: 'src/runners/rstest.ts',
    vitest: 'src/runners/vitest.ts',
  },
  platform: 'neutral',
  target: 'es2024',
})
