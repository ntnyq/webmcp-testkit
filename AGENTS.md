# Repository Guidelines

## Rules

When adding or modifying source code or dotenv files, follow the [comment guidelines](.agents/rules/comments.md) and use the global `$add-comments` skill.

## Project Structure & Module Organization

- `src/` exposes the public core through `index.ts`. Keep registry, execution, types and JSON handling in `src/core/`, Ajv in `src/validators/`, metadata matchers in `src/matchers/`, and runner adapters in `src/runners/` with shared lifecycle helpers in `src/runners/shared/`.
- `tests/` holds core and adapter tests; `tests/fixtures/` contains intentional failure cases exercised by package checks.
- `examples/` contains executable cart examples and tests for each runner.
- `scripts/` verifies package exports, consumer types, and runner lifecycle cleanup.
- `docs/contributing/architecture.md` describes ownership and public contracts. Keep `README.md` and `README.zh-CN.md` aligned when changing documented behavior.
- `dist/` is generated ESM and declaration output; do not edit or commit it.

Keep Ajv and test runner imports out of core. Each runner adapter must import only its own host runner.

## Build, Test, and Development Commands

Use Node.js `^22.18.0 || ^24.11.0 || >=26.0.0` and the pinned `pnpm@12.30.1`. Install Bun 1.5.0 for the full suite and package checks.

- `pnpm install --frozen-lockfile`: install dependencies reproducibly.
- `pnpm build`: generate JavaScript and declarations with tsdown.
- `pnpm dev`: rebuild automatically as source files change.
- `pnpm typecheck`: check TypeScript without emitting files.
- `pnpm test`: run Vitest, Jest, Mocha, Node.js, Bun, and Rstest sequentially.
- `pnpm test:package`: verify packaged exports, consumer types, and teardown diagnostics.
- `pnpm format` / `pnpm format:check`: format files or check formatting with oxfmt.
- `pnpm lint`: run oxlint.
- `pnpm release:check`: run the complete local validation pipeline without releasing.

Tests import built package exports. Run `pnpm build` before lint, standalone tests, package checks, or typechecking after source changes.

## Coding Style & Naming Conventions

Use strict TypeScript and ESM, two-space indentation, LF endings, single quotes, no semicolons, and trailing commas. oxfmt uses an 80-column print width. Follow existing camelCase filenames and functions, PascalCase types, and uppercase constants such as `RE_TOOL_NAME`. Use explicit type imports and `.js` extensions for relative source imports. Husky runs nano-staged formatting and lint fixes before commits.

## Testing Guidelines

Name Vitest, Node.js, Bun, and Rstest tests `*.test.ts`; use `*.test.mjs` in Jest and Mocha directories. Run individual suites with `pnpm test:vitest`, `pnpm test:jest`, `pnpm test:mocha`, `pnpm test:node`, `pnpm test:bun`, or `pnpm test:rstest`.

Add behavioral regressions for changed contracts, including validation failures, cancellation, isolation, and cleanup where relevant. Await rejected calls and restore fake timers. No numeric coverage threshold is configured.

## Commit & Pull Request Guidelines

Follow the history's Conventional Commit style: `feat: ...`, `chore: ...`, or `chore(deps): ...`. Keep commits focused. Describe the problem, resulting behavior, and validation in pull requests; link relevant issues. Run `pnpm release:check` before requesting review and include documentation or example updates for public API changes.
