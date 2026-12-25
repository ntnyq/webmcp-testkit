import { defineConfig } from 'tsdown'

export default defineConfig({
  clean: true,
  dts: true,
  entry: {
    ajv: 'src/validators/ajv.ts',
    index: 'src/index.ts',
    jest: 'src/runners/jest.ts',
    mocha: 'src/runners/mocha.ts',
    vitest: 'src/runners/vitest.ts',
  },
  platform: 'neutral',
  target: 'es2024',
})
