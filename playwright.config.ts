import { defineConfig } from '@playwright/test'
import type { WebMcpMode } from 'webmcp-testkit/playwright'

export default defineConfig<{ webmcpMode: WebMcpMode }>({
  projects: [
    {
      name: 'injected',
      use: {
        webmcpMode: 'injected',
      },
    },
    {
      name: 'native',
      use: {
        launchOptions: {
          args: ['--enable-experimental-web-platform-features'],
        },
        webmcpMode: 'native',
      },
    },
  ],
  testDir: 'tests/playwright',
  timeout: 10000,
})
