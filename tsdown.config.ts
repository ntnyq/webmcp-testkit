import { defineConfig } from 'tsdown'

export default defineConfig({
  clean: true,
  dts: true,
  entry: [
    'src/index.ts',
    'src/ajv.ts',
    'src/vitest.ts',
    'src/jest.ts',
    'src/mocha.ts',
  ],
  platform: 'neutral',
  target: 'es2024',
})
