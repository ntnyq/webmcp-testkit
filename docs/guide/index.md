# Getting started

## Install

```sh
pnpm add -D webmcp-testkit vitest
```

Requires Node.js `^22.18.0 || ^24.11.0 || >=26.0.0` and ESM. Install the dependencies for the integration you use:

| Integration                    | Install as dev dependencies                | API                                                         |
| ------------------------------ | ------------------------------------------ | ----------------------------------------------------------- |
| Vitest 5                       | `webmcp-testkit vitest`                    | `test`, `createWebMcpTest`, `webMcpMatchers` from `/vitest` |
| Jest 30.5.1+ (30.x)            | `webmcp-testkit jest @jest/globals expect` | `setupWebMcp`, `webMcpMatchers` from `/jest`                |
| Mocha 12                       | `webmcp-testkit mocha`                     | `setupWebMcp` from `/mocha`                                 |
| Node.js Test Runner            | `webmcp-testkit @types/node`               | `setupWebMcp` from `/node`                                  |
| Bun 1.5+                       | `webmcp-testkit @types/bun@^1.5`           | `test`, `createWebMcpTest`, `webMcpMatchers` from `/bun`    |
| Rstest 1                       | `webmcp-testkit @rstest/core@^1`           | `test`, `createWebMcpTest`, `webMcpMatchers` from `/rstest` |
| [Playwright 1.66.1](./browser) | `webmcp-testkit @playwright/test@1.66.1`   | `webmcp-testkit/playwright`                                 |

Runner dependencies are optional peers; importing one adapter does not load another runner. Jest's `expect` package provides matcher types; keep it and `@jest/globals` on the same version as Jest. Ajv is a runtime dependency used by all default integrations. Mocha TypeScript tests can install `@types/mocha` separately.

## Write a test

Save this test as `greet.test.ts`.

<!--@include: @/../README.md#quick-start-->

## Run the test

```sh
pnpm exec vitest run greet.test.ts
```

The assertions check the greeting and the error for invalid input. Next, [configure your runner](./runners) or [explore the cart examples](./examples).
