# Development

## Set up the workspace

Use Node.js `^22.18.0 || ^24.11.0 || >=26.0.0` and pnpm 12.30.1. Install Bun 1.5.0 for the full test suite and package checks. Run commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Tests import the built package exports. After editing source files, rebuild before running standalone tests, lint or type checks. Use `pnpm dev` to rebuild ESM and declarations as files change.

## Test a change

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

Run `pnpm format` to apply formatting. To focus on one integration, use `pnpm test:vitest`, `pnpm test:jest`, `pnpm test:mocha`, `pnpm test:node`, `pnpm test:bun` or `pnpm test:rstest`. See the [runner examples](../guide/examples) for the tests each adapter runs.

Run `pnpm exec playwright install chromium` and `pnpm test:playwright` for the separate [browser suite](../guide/browser). CI runs this suite on Linux.

## Check the package

`pnpm test:package` verifies the packed file list, entry dependencies and public declarations in an isolated consumer. It checks that core loads without a test runner. Intentional failures exercise cleanup after pending calls, assertion failures and runner timeouts.

Run `pnpm release:check` before review. It checks formatting, builds the package, runs lint and type checks, executes all six suites and verifies the package. CI runs the suites on Linux, macOS and Windows with Node.js 22, 24 and 26.

## Edit the documentation

```sh
pnpm docs:dev
pnpm docs:build
pnpm docs:preview
```

English pages are grouped under `docs/guide/`, `docs/api/` and `docs/contributing/`. Add the corresponding Chinese page under `docs/zh/` with the same relative path. Update both menus in `docs/.vitepress/config.ts`. The quick start includes the test from each README. The example pages load source files directly from `examples/`.

Build the site separately before previewing it. Set the Vercel project’s Root Directory to `docs` and include files outside that directory so VitePress can read both READMEs, `examples/` and `tests/setup.ts`. The [deployment configuration](https://github.com/ntnyq/webmcp-testkit/blob/main/docs/vercel.json) runs `pnpm run build` and serves `.vitepress/dist` relative to `docs/`.
