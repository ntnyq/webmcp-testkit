# 运行器示例

以下示例取自仓库的 `examples/` 目录。在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm build`，再运行对应的测试命令。每条命令都会执行该运行器的测试套件和示例。

## 购物车工具

Vitest、Node.js、Bun 和 Rstest 示例共用以下注册函数。每个测试传入自己的购物车状态，调用返回的卸载函数可以注销工具。

<<< ../../../examples/cart.ts

## Vitest 5

运行 `pnpm test:vitest`。项目通过 `vitest.config.ts` 加载以下设置，注册 `toHaveTool` 等断言。

<<< ../../../tests/setup.ts

测试分别检查添加商品、拒绝无效数量和隔离并发调用。

<<< ../../../examples/cart.test.ts

## Jest 30

运行 `pnpm test:jest`。在测试体内调用 `getWebMcp()` 获取当前测试的实例。

<<< ../../../examples/jest/cart.test.mjs

## Mocha 12

运行 `pnpm test:mocha`。示例使用 Node.js 内置断言库。

<<< ../../../examples/mocha/cart.test.mjs

## Node.js

运行 `pnpm test:node`。将当前测试的上下文传给 `setupWebMcp`，以便在测试结束时清理工具。

<<< ../../../examples/node/cart.test.ts

## Bun 1.5

安装 Bun 后运行 `pnpm test:bun`。

<<< ../../../examples/bun/cart.test.ts

## Rstest 1

运行 `pnpm test:rstest`。

<<< ../../../examples/rstest/cart.test.ts
