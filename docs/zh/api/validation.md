# Schema、序列化与错误

默认 `/ajv` 使用严格 JSON Schema 2020-12：不转换输入类型、不补默认值、不删除额外字段。Schema 在注册时编译，调用业务回调前校验输入。支持本地 `$ref` 和 `$defs`；远程引用、自定义 format、异步 Schema 会显式失败。每份 Schema 使用独立编译器，不共享 `$id` 命名空间。

输入和输出分别经历一次 JSON 序列化及解析；输入必须解析为对象。回调修改输入不会污染测试传入的对象，输出也不会暴露回调持有的对象引用。JSON 字符串不会被二次解析。顶层 `undefined`、BigInt、循环引用会导致 `SERIALIZATION_ERROR`；嵌套的 `undefined`、`NaN` 和 `toJSON()` 使用普通 JSON 语义。

`ToolCallResult.value` 保留为 `unknown`，使用前需自行缩窄或解析。工具可以返回普通 JSON，无需 MCP 结果信封；`{ isError: true }` 是正常返回的业务结果。

错误统一使用 `WebMcpTestkitError`，提供 `code`、原始 `cause` 和结构化 `issues`。输入和输出校验问题包含 JSON Pointer `path`、`keyword`、`message`。

| 错误码                                 | 含义                                                     |
| -------------------------------------- | -------------------------------------------------------- |
| `INVALID_OPTIONS`                      | 缺少校验器、超时或信号无效，或无法读取调用选项。         |
| `INVALID_TOOL` / `DUPLICATE_TOOL`      | 工具元数据无效或名称已被占用。                           |
| `INVALID_SCHEMA`                       | Schema 无效、无法序列化或使用了不支持的特性。            |
| `TOOL_NOT_FOUND`                       | 找不到指定工具，或工具句柄已失效。                       |
| `INVALID_INPUT`                        | 输入解析后为非对象值，或未通过输入校验。                 |
| `INVALID_OUTPUT`                       | 解析后的返回值未通过输出校验。                           |
| `EXECUTION_FAILED`                     | 回调或校验器抛出异常，或校验器返回了非数组值。           |
| `SERIALIZATION_ERROR`                  | 输入或输出无法完成 JSON 序列化及解析。                   |
| `ABORTED` / `TIMED_OUT`                | 调用或等待被取消或超时。注册被取消时也会返回 `ABORTED`。 |
| `DISPOSED`                             | 实例已关闭，或在操作期间被释放。                         |
| `NO_ACTIVE_TEST` / `OVERLAPPING_TESTS` | 在测试外获取实例，或多个测试的钩子生命周期重叠。         |
| `PENDING_CALLS`                        | 检查时仍有调用等待完成。                                 |
