import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    exclude: ['tests/fixtures/**'],
    include: ['tests/**/*.test.ts', 'examples/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    watch: false,
  },
})
