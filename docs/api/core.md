# Independent core

```ts
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const webmcp = createWebMcpTestkit({ validator: createAjvValidator() })
try {
  // Register and call application tools.
} finally {
  webmcp.dispose()
}
```

The core requires an explicit `SchemaValidator`. Its `compile(schema)` method synchronously returns a function that validates without mutating input and returns an empty issue array on success. It must throw for unsupported schemas. A validator that returns a Promise or another non-array value fails the call with `EXECUTION_FAILED` at the corresponding validation step. This is the extension boundary for validation libraries; future test runner adapters can manage the same core lifecycle without changing application registration code.
