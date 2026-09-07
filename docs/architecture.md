# Architecture and roadmap

The initial implementation follows the Vitest design from task `01a07981-c205-7340-b9a5-25e5c427a966`. It ships one npm package with five explicit entries.

| Entry                   | Responsibility                                                              | Runtime imports             |
| ----------------------- | --------------------------------------------------------------------------- | --------------------------- |
| `webmcp-testkit`        | Registration, JSON boundaries, execution, cancellation, errors, diagnostics | No external runtime modules |
| `webmcp-testkit/ajv`    | Strict synchronous JSON Schema 2020-12 compilation                          | Ajv                         |
| `webmcp-testkit/vitest` | Test fixture lifecycle, configurable test factory, metadata matcher         | Vitest, Ajv, core           |
| `webmcp-testkit/jest`   | Per-test hooks and metadata matcher                                         | Jest globals, Ajv, core     |
| `webmcp-testkit/mocha`  | Per-test hooks with an assertion-library-independent getter                 | Mocha, Ajv, core            |

## Ownership

`createToolRegistry` owns registration metadata, callback references, compiled validators, and registration signal listeners. Registration is atomic: validation or compilation failure preserves the registry. Registration release compares entry identity so an old signal cannot remove a replacement.

`createWebMcpTestkit` owns invocation IDs, call records, controllers, and timers. It captures a registration and JSON input at call time. The controller is installed before user-controlled input serialization, so reentrant disposal cannot start a callback on a closed kit. Schema compilers are similarly followed by another availability check before registration commits.

Invocation cancellation and registration cancellation are independent. A race between execution and cancellation resolves one caller outcome. Both branches have rejection handlers. After cancellation, execution checks the signal before serializing a late result, so cancelled output cannot introduce additional serialization side effects. Cancellation cannot undo callback side effects or forcibly terminate ignored asynchronous work.

The `SchemaValidator` interface is synchronous and must not mutate input. Core requires it explicitly. The Ajv adapter creates one compiler per registration, avoiding shared `$id` collisions and allowing compiler state to be released with the tool.

The Vitest entry creates a fresh kit for each requested fixture, observes the test context's abort signal, checks for pending calls on teardown, and disposes in a nested `finally`. No global registry or browser property is installed. Matcher registration is explicit. Consumers can configure a test API and extend it with application fixtures.

Jest and Mocha share an internal `createWebMcpLifecycle` module. `setupWebMcp` registers native per-test hooks and returns an accessor to the currently active kit. Each suite setup has its own closure; nested suites can create separate kits. The teardown clears the accessor before checking pending calls and disposes in `finally`, so failures and runner timeouts cannot leave the next test using the previous instance. Access outside the active lifecycle throws `NO_ACTIVE_TEST`; overlapping setup throws `OVERLAPPING_TESTS`.

This design preserves native test functions, parameterized tests, Mocha contexts, and runner timeout behavior. The Jest hook adapter requires sequential tests within a suite; it does not claim `test.concurrent` isolation. Tool cancellation is cooperative, so application asynchronous work still needs to honor the execution signal. The metadata matcher implementation is shared internally by Jest and Vitest, while their type augmentations stay in their separate entries.

## Public contracts

- `RegistrarPort` is an application injection boundary exposing `registerTool`, not a full browser `ModelContext` replacement.
- `listTools` and `callTool` are testkit conveniences, distinct from browser discovery and execution APIs.
- Schema validation is a deterministic testkit policy rather than a claim about every browser implementation.
- Dynamic calls return `unknown`; there is no unchecked result generic.
- Core imports neither a test runner nor Ajv. Vitest, Jest, and Mocha integrations import only their own host runner.
- All public exports resolve to built ESM and declarations. Tests import these exports, and package checks reproduce the packed file list in an isolated consumer.

The design's protocol baseline is [WebMCP revision 50c4b7fd6c4402731271649bc544b662b061ed44](https://github.com/webmachinelearning/webmcp/blob/50c4b7fd6c4402731271649bc544b662b061ed44/index.bs). Fixture behavior follows [Vitest test context](https://vitest.dev/guide/test-context.html), and schema policy uses [Ajv options](https://ajv.js.org/options.html).

## Verification

The suite covers application state changes, schema failures before side effects, metadata copies, input and output isolation, callback errors with original causes, registration disposal, individual call cancellation, fake timers, concurrent fixtures, custom timeouts, matcher diagnostics, and public types.

`pnpm test:package` verifies package entry files and declarations in a temporary consumer, imports core without any test runner installation in that consumer, and runs a deliberately unfinished invocation through Vitest. That test must fail with pending-call diagnostics while its teardown still unregisters tools and cancels the invocation. Jest and Mocha are also exercised in isolated consumer subprocesses: public types must compile, and intentionally leaking tests, assertion failures, and runner timeouts must preserve diagnostics while releasing all registrations and calls. The temporary directory is removed afterwards.

## Future work

1. Add another test runner only when there is a concrete integration requirement. Give it a separate entry and optional peer dependency, keep runner imports out of core, and verify isolation, cancellation, failure cleanup, and public types in that runner.
2. Add browser environment tests for explicit dependency injection. Memory-based tests in a real browser still do not establish native WebMCP conformance.
3. Implement a native adapter against a pinned browser version and protocol revision. Document input/output encoding and frame identity; avoid automatic retries that could execute side effects twice.
4. Consider global installation and declarative forms separately. They require ownership and restoration rules, DOM lifecycle tests, and explicit concurrency limits.

No exports are reserved for unimplemented adapters. Global installation, browser protocol emulation, MCP transports, and LLM selection quality are outside this release.
