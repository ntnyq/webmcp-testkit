# 架构与路线图

`webmcp-testkit` 通过一个 npm 包提供十个 ESM 入口。应用通过 `RegistrarPort` 注入注册函数，测试运行器负责创建和释放实例。

## 模块依赖

| 入口                        | 职责                                 | 运行时依赖                         |
| --------------------------- | ------------------------------------ | ---------------------------------- |
| `webmcp-testkit`            | 注册、序列化、执行、取消、错误与诊断 | 无外部依赖                         |
| `webmcp-testkit/ajv`        | 严格同步编译 JSON Schema 2020-12     | Ajv                                |
| `webmcp-testkit/vitest`     | 测试夹具、工厂函数与断言             | Vitest、Ajv、核心模块              |
| `webmcp-testkit/jest`       | 测试钩子与断言                       | Jest globals、Ajv、核心模块        |
| `webmcp-testkit/mocha`      | 测试钩子与实例访问函数               | Mocha、Ajv、核心模块               |
| `webmcp-testkit/node`       | 测试上下文与 `t.after()` 清理        | Ajv、核心模块                      |
| `webmcp-testkit/bun`        | 测试夹具、工厂函数与断言             | Bun test、Ajv、核心模块            |
| `webmcp-testkit/rstest`     | 测试夹具、工厂函数与断言             | Rstest、Ajv、核心模块              |
| `webmcp-testkit/browser`    | 显式安装与释放文档注册接口           | Ajv、核心模块                      |
| `webmcp-testkit/playwright` | 文档注入与原生工具执行               | Playwright Test、Node.js、核心模块 |

`tsdown.config.ts` 中的命名入口对应 `package.json` 中的导出路径。根入口仅导出 `src/core/` 的公开 API。校验器、断言和共享生命周期逻辑分别位于 `src/validators/`、`src/matchers/` 和 `src/runners/shared/`。每个适配器只导入自己的运行器，并在对应入口扩展类型。

## 注册与执行

`createToolRegistry` 管理元数据、回调、编译后的校验函数和注册信号监听器。元数据检查和 Schema 编译均成功后，工具才会加入注册表。注销前会核对注册对象的身份，避免旧信号移除同名的新工具。

`registrar` 与 `toolManager` 共用注册表。扁平定义和[面向智能体的定义](https://webmachinelearning.github.io/webmcp/#dictdef-toolmanagertool)统一转换为扁平的 `ToolMetadata`。嵌套定义要求同时提供输入和输出 Schema。

核心要求显式传入同步的 `SchemaValidator`。校验器应保持被校验的值不变。Ajv 适配器为每份 Schema 创建独立的编译器，避免不同工具的 `$id` 冲突。输出校验在结果解析后执行。关闭 `validateOutput` 仍会编译 Schema 并执行序列化。

`createWebMcpTestkit` 在序列化输入前建立取消控制器。即使用户的序列化逻辑触发实例释放，已关闭的实例也不会启动新回调。取消调用后会跳过迟到结果的序列化。业务回调需要监听执行信号来停止异步工作，已发生的副作用仍然保留。`createMockTool` 也使用执行信号清除延迟计时器。

## 调用记录与清理

`createHistory` 按调用顺序分配递增 ID，读取时返回深拷贝。输入和输出快照复用序列化结果。未完成的调用单独保存，即使历史记录超过条数限制，`assertIdle()` 和测试结束时的检查仍能报告所有未完成调用。

- Vitest、Bun 和 Rstest 共用 `createWebMcpFixture`，按需创建实例，监听测试取消信号，并在检查未完成调用后通过 `finally` 释放实例。断言需显式注册。
- Node.js 的 `setupWebMcp(t, options)` 直接使用 `createTestScope`。每个并发子测试传入自己的上下文，通过 `t.signal` 和 `t.after()` 管理清理。
- Jest 和 Mocha 共用 `createWebMcpLifecycle`。每个套件通过闭包维护活动实例。测试结束时先清空实例访问函数的引用，再检查并释放实例。测试外访问会触发 `NO_ACTIVE_TEST`，生命周期重叠会触发 `OVERLAPPING_TESTS`。同一 Jest 套件中的测试应串行执行。

## 本地工具发现

[ToolSource](https://webmachinelearning.github.io/webmcp/#toolsource) 观察单个实例的注册表。注册表更新后，观察者在微任务中比较按名称排序的注册对象，批量发布新的工具句柄。执行时会核对句柄身份，避免旧句柄调用同名的新工具。等待注册和移除的操作同步检查每次变更，因此可以观察同一批次内的中间状态。

[ToolManager 就绪接口](https://webmachinelearning.github.io/webmcp/#dom-toolmanager-waitfortoolsuntil) 单独跟踪每个初始化 Promise。每项初始化在完成、失败或超时后解除等待。各等待操作独立管理超时和取消监听器。释放实例时先停止观察、拒绝未完成的等待并清理计时器，再注销工具。只有工具执行会写入调用记录。

## 契约快照

`src/core/manifest.ts` 同步导出按名称排序、带版本号的 JSON 元数据。根入口的 `diffToolManifests` 按工具名匹配快照，通过相对于工具的 JSON Pointer 报告差异。收窄输入范围和扩大输出范围都可能影响调用方。未知关键字和注解变更需要人工复核。比较过程只检查结构，跳过引用解析、校验和工具执行。

## 公开契约与验证

扁平定义遵循[固定版本的 WebMCP 草案](https://github.com/webmachinelearning/webmcp/blob/50c4b7fd6c4402731271649bc544b662b061ed44/index.bs)。`RegistrarPort` 仅提供注册能力。`listTools()`、`callTool()` 和校验规则由测试包定义。动态调用结果的类型为 `unknown`，使用前需缩窄类型。

测试通过构建后的公开入口验证业务状态、数据隔离、取消、超时和并发行为。独立消费项目会检查 ESM、类型声明、依赖边界和失败后的资源清理，见[开发指南](./)。

## 浏览器资源管理

[Playwright 夹具](../guide/browser)按页面隔离注册表。注入模式使用独立脚本安装两个注册接口，在当前文档中保存取消控制器。测试进程通过绑定到文档的句柄取消指定调用。原生模式使用独立的 Chromium CDP 会话，按主框架过滤工具，通过注册 ID 发起单次调用。两种模式均接受 JSON 对象，并返回解码结果及其 JSON 文本。

## 表单与文档生命周期

每个文档独立观察表单，注册时保存字段和元数据快照。注册失效时取消等待中的提交。内存工具源和注入模式共用来源检查，按注册实例保存授权信息。子框架客户端绑定到当前文档，导航或移除时取消操作。
