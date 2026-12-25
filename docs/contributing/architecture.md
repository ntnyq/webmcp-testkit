# Architecture and roadmap

The npm package exposes ten ESM entry points. Applications accept a registration port, and each runner adapter manages the testkit lifecycle.

| Entry                       | Responsibility                                                                 | Runtime imports                |
| --------------------------- | ------------------------------------------------------------------------------ | ------------------------------ |
| `webmcp-testkit`            | Registration, JSON boundaries, execution, cancellation, errors, diagnostics    | No external runtime modules    |
| `webmcp-testkit/ajv`        | Strict synchronous JSON Schema 2020-12 compilation                             | Ajv                            |
| `webmcp-testkit/vitest`     | Test fixture lifecycle, configurable test factory, discovery and call matchers | Vitest, Ajv, core              |
| `webmcp-testkit/jest`       | Per-test hooks and discovery and call matchers                                 | Jest globals, Ajv, core        |
| `webmcp-testkit/mocha`      | Per-test hooks with an assertion-library-independent getter                    | Mocha, Ajv, core               |
| `webmcp-testkit/node`       | Context-bound kit and teardown via `t.after()`                                 | Ajv, core                      |
| `webmcp-testkit/bun`        | Fixture factory and discovery and call matchers                                | Bun test, Ajv, core            |
| `webmcp-testkit/rstest`     | Fixture factory and discovery and call matchers                                | Rstest, Ajv, core              |
| `webmcp-testkit/browser`    | Explicit document registration and cleanup                                     | Ajv, core                      |
| `webmcp-testkit/playwright` | Document injection and native tool execution                                   | Playwright Test, Node.js, core |

## Module dependencies

The named entries in `tsdown.config.ts` map source files to the stable filenames in `package.json`. The root entry (`src/index.ts`) re-exports only the public core API.

| Source                                               | Allowed dependencies                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `src/core/`                                          | Other core modules                                                                          |
| `src/validators/`                                    | Core and the corresponding validation library                                               |
| `src/matchers/`                                      | Core                                                                                        |
| `src/runners/shared/`                                | Core, validators, matchers and other shared runner utilities                                |
| `src/runners/{vitest,jest,mocha,node,bun,rstest}.ts` | Shared utilities, core, validators, matchers and the entry's own runner and assertion types |
| `src/browser/`, `src/runners/playwright.ts`          | Core, shared registry setup, Node.js and Playwright on the host                             |

Keep runner-specific imports and matcher type augmentations in individual entries. A combined runner entry would load unrelated optional peers.

The six in-memory adapters capture validation and timeout options at setup. For each test, `createRunnerTestkit` creates a new kit with the supplied validator or a fresh Ajv validator. An omitted timeout uses the core default.

## Ownership

`createToolRegistry` owns registration metadata, callback references, compiled validators, and registration signal listeners. Registration is atomic: validation or compilation failure preserves the registry. Registration release compares entry identity so an old signal cannot remove a replacement.

Each kit owns a history and a pending-call map. `createHistory` assigns increasing invocation IDs and limits retention at invocation time. The pending map keeps references to active records independently of eviction, so teardown and idle diagnostics still include their names and IDs. Optional snapshots reuse the serialized input and successful result text without invoking user serialization twice. Each history read returns a deep copy.

`createMockTool` produces a flat definition and uses the execution signal to cancel its own delay. The normal registry and executor handle schema checks, failures and cancellation.

`createWebMcpTestkit` owns controllers and timers. It captures a registration and JSON input at call time. The controller is installed before user-controlled input serialization, so reentrant disposal cannot start a callback on a closed kit. Schema compilers are similarly followed by another availability check before registration commits.

Invocation cancellation and registration cancellation are independent. A race between execution and cancellation resolves one caller outcome. Both branches have rejection handlers. After cancellation, execution checks the signal before serializing a late result, so cancelled output cannot introduce additional serialization side effects. Cancellation cannot undo callback side effects or forcibly terminate ignored asynchronous work.

Both `registrar` and `toolManager` use the same registry. It normalizes flat definitions and [agent-facing WebMCP definitions](https://webmachinelearning.github.io/webmcp/#dictdef-toolmanagertool) to flat `ToolMetadata` snapshots. Nested definitions require both schemas. Cross-document tools without natural language properties are outside this JSON executor.

The executor validates the parsed output before marking a call successful. An output mismatch records `INVALID_OUTPUT` with issues on the error. The kit option `validateOutput: false` skips this step while preserving compilation, discovery and serialization.

The `SchemaValidator` interface is synchronous and must not mutate the value being checked. Core requires it explicitly. The Ajv adapter creates one compiler per schema, avoiding shared `$id` collisions and allowing compiler state to be released with the tool.

Vitest, Bun and Rstest share `createWebMcpFixture`. It creates a fresh kit for each requested fixture, observes the test context's abort signal, checks for pending calls on teardown, and disposes in a nested `finally`. No global registry or browser property is installed. Matcher registration is explicit. Consumers can configure a test API and extend it with application fixtures.

Node.js uses the same `createTestScope` directly. Each `setupWebMcp(t, options)` call returns a new kit, observes `t.signal` and registers cleanup with `t.after()`. Concurrent subtests pass their own contexts. The `node:test` import is type-only.

Jest and Mocha share an internal `createWebMcpLifecycle` module. `setupWebMcp` registers native per-test hooks and returns an accessor to the currently active kit. Each suite setup has its own closure; nested suites can create separate kits. The teardown clears the accessor before checking pending calls and disposes in `finally`, so failures and runner timeouts cannot leave the next test using the previous instance. Access outside the active lifecycle throws `NO_ACTIVE_TEST`; overlapping setup throws `OVERLAPPING_TESTS`.

This design preserves native test functions, parameterized tests, Mocha contexts, and runner timeout behavior. The Jest hook adapter requires sequential tests within a suite; it does not claim `test.concurrent` isolation. Tool cancellation is cooperative, so application asynchronous work still needs to honor the execution signal. The matcher implementation is shared internally by Jest, Vitest, Bun and Rstest, while their type augmentations stay in their separate entries.

## Local tool discovery

The registry notifies discovery after committing an insertion or removing the exact registration. Each registration owns a unique private metadata object. Sources compare sorted references before publishing a fresh array of detached handles in a microtask. A handle passes its expected identity to the executor, which checks it after reading call options and before serializing input. This prevents stale handles from invoking replacements and lets ongoing calls finish against the captured registration.

The local [ToolSource](https://webmachinelearning.github.io/webmcp/#toolsource) models one registry. Observation ends on source abort or kit disposal. The testkit uses microtasks for deterministic batching and supports explicit provider kits. Registration waits check each mutation synchronously so a removal followed by an immediate replacement is observable.

The [ToolManager readiness API](https://webmachinelearning.github.io/webmcp/#dom-toolmanager-waitfortoolsuntil) tracks each initialization promise separately. Settlement or the kit timeout releases a hold exactly once. Waiters own their deadlines and abort listeners independently. Disposal stops observers, rejects pending waits and clears readiness timers before unregistering tools. Only execution enters the call history and pending-call map.

## Contract snapshots

`src/core/manifest.ts` copies the registry's sorted metadata into a versioned JSON document. Export is synchronous and independent of ToolSource microtasks. The root entry exposes `diffToolManifests` for offline comparisons across test runs. It indexes detached snapshots by exact tool name and reports JSON Pointers relative to each tool. Input narrowing and output widening can break existing consumers. Unknown schema keywords and annotation edits go to manual review. The comparator uses local structural rules without resolving references, invoking validators or executing tools.

## Public contracts

- `RegistrarPort` is an application injection boundary exposing `registerTool`, not a full browser `ModelContext` replacement.
- `listTools` and `callTool` are testkit conveniences, distinct from browser discovery and execution APIs.
- Schema validation is a deterministic testkit policy rather than a claim about every browser implementation.
- Dynamic calls return `unknown`; there is no unchecked result generic.
- Core imports neither a test runner nor Ajv. Each adapter may import only its own runner.
- All public exports resolve to built ESM and declarations. Tests import these exports, and package checks reproduce the packed file list in an isolated consumer.

The flat format's protocol baseline is [WebMCP revision 50c4b7fd6c4402731271649bc544b662b061ed44](https://github.com/webmachinelearning/webmcp/blob/50c4b7fd6c4402731271649bc544b662b061ed44/index.bs). Fixture behavior follows [Vitest test context](https://vitest.dev/guide/test-context.html), and schema policy uses [Ajv options](https://ajv.js.org/options.html).

## Verification

The suite covers application state changes, schema failures before side effects, metadata copies, input and output isolation, callback errors with original causes, registration disposal, individual call cancellation, fake timers, concurrent fixtures, custom timeouts, matcher diagnostics, and public types.

`pnpm test:package` verifies package entry files and declarations in a temporary consumer, checks each entry’s external dependencies across shared JavaScript and declaration files, imports core without any test runner installation in that consumer, and runs a deliberately unfinished invocation through Vitest. That test must fail with pending-call diagnostics while its teardown still unregisters tools and cancels the invocation. Node.js, Bun, Rstest, Jest and Mocha are also exercised in isolated consumer subprocesses: public types must compile, and intentionally leaking tests, assertion failures, and runner timeouts must preserve diagnostics while releasing all registrations and calls. The temporary directory is removed afterwards.

## Browser ownership

The [Playwright fixture](../guide/browser) shares no registry across pages. In injected mode a standalone bundle installs the two registration ports and owns the current document’s controllers. The host uses a document-bound handle to cancel only the intended call. Native mode uses a separate Chromium CDP session, filters registrations by main frame and dispatches once by registration ID. Both modes expose JSON objects as input and return the decoded result alongside its JSON text.

## Form and document lifetimes

Each document observes its own forms. A registration captures control identities and metadata. Releasing it cancels pending confirmation. In-memory sources and injected frame clients share origin checks. Grants belong to registration identities. Frame clients use document-bound handles and cancel operations on document replacement or frame detachment.
