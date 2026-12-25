import { defineConfig } from '@rstest/core'

export default defineConfig({
  include: ['tests/rstest/**/*.test.ts', 'examples/rstest/**/*.test.ts'],
})
