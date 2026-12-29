# 注册与调用

| API                                               | 行为                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| `registrar.registerTool(tool, { signal? })`       | 校验元数据和 Schema 后注册工具，返回 Promise。重名注册失败并保留原工具。 |
| `listTools()`                                     | 按名称排序的元数据副本，不包含执行回调。                                 |
| `callTool(name, input?, { signal?, timeoutMs? })` | 校验并执行工具，返回 `{ serialized, value }`；省略输入时使用 `{}`。      |
| `getCalls()`                                      | 默认按调用顺序返回 `{ id, toolName, status, errorCode? }` 的副本。       |
| `assertIdle()`                                    | 存在 pending 调用时抛出包含工具名和调用 ID 的诊断错误。                  |
| `dispose()`                                       | 注销工具、取消 pending 调用并永久关闭实例；可重复调用。                  |

工具名由 1 至 128 个 ASCII 字母、数字、下划线、点或连字符组成。提供描述时必须包含非空白字符。

```ts
const registration = new AbortController()
await webmcp.registrar.registerTool(tool, { signal: registration.signal })

// 取消单次调用，保留工具注册。
const execution = new AbortController()
const pending = webmcp.callTool(tool.name, input, {
  signal: execution.signal,
  timeoutMs: 250,
})
const assertion = expect(pending).rejects.toMatchObject({ code: 'ABORTED' })
execution.abort()
await assertion

// 组件卸载时注销工具，已开始的调用可以继续。
registration.abort()
```

注册 signal 的 abort 只注销工具，已开始的调用可以继续。调用 signal 的 abort 只取消该次调用；回调通过第二参数 `{ signal }` 感知取消。每次调用默认超时 1,000 毫秒，支持覆盖；取值必须是 1 到 2,147,483,647 的整数。超时使用普通计时器，可以通过 `vi.useFakeTimers()` 控制。

取消是协作式的：testkit 会结束等待，但无法回滚已有副作用，也无法强行中断忽略 signal 的异步工作或同步阻塞代码。取消后的迟到结果不会改变调用终态。

fixture 结束时若调用仍未完成，会报告 `PENDING_CALLS`，同时保证清理。请始终 await 调用及取消后的失败结果。正常测试可以让 fixture 自动注销工具；针对组件卸载的测试应主动断言工具消失。
