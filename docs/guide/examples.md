# Runner examples

From the repository root, run `pnpm install --frozen-lockfile` and `pnpm build`. Each command below runs the selected runner's tests and examples.

## Cart tool

Vitest, Node.js, Bun and Rstest share this registration function. Each test passes in its own cart state and calls the returned function to unregister the tool.

<<< ../../examples/cart.ts

## Vitest 5

Run `pnpm test:vitest`. The setup file in `vitest.config.ts` registers matchers such as `toHaveTool`.

<<< ../../tests/setup.ts

These tests check state changes, invalid quantities and concurrent registrations.

<<< ../../examples/cart.test.ts

## Jest 30

Run `pnpm test:jest`. Call `getWebMcp()` inside the test to access its registry.

<<< ../../examples/jest/cart.test.mjs

## Mocha 12

Run `pnpm test:mocha`. This example uses Node's built-in assertions.

<<< ../../examples/mocha/cart.test.mjs

## Node.js

Run `pnpm test:node`. Pass the current test context to `setupWebMcp` to schedule cleanup.

<<< ../../examples/node/cart.test.ts

## Bun 1.5

Install Bun and run `pnpm test:bun`.

<<< ../../examples/bun/cart.test.ts

## Rstest 1

Run `pnpm test:rstest`.

<<< ../../examples/rstest/cart.test.ts
