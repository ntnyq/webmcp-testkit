# 独立核心与后续扩展

```ts
import { createWebMcpTestkit } from 'webmcp-testkit'
import { createAjvValidator } from 'webmcp-testkit/ajv'

const webmcp = createWebMcpTestkit({ validator: createAjvValidator() })
try {
  // 注册并调用应用工具。
} finally {
  webmcp.dispose()
}
```

核心入口不导入任何测试运行器或 Ajv，必须显式传入 `SchemaValidator`。校验函数必须同步返回问题数组，校验通过时返回空数组。返回 Promise 或其他非数组值会导致调用以 `EXECUTION_FAILED` 失败。输入校验失败时，工具回调不会执行。传入无效的 `signal` 或读取调用选项失败时会返回 `INVALID_OPTIONS`。六个适配器共用同一个核心，业务注册接口不需要变化。
