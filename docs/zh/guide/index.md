# 快速开始

## 安装

```sh
pnpm add -D webmcp-testkit vitest
```

运行环境为 Node.js `^22.18.0 || ^24.11.0 || >=26.0.0`，使用 ESM。按需安装对应运行器：

| 集成                           | 开发依赖                                   | 入口                        |
| ------------------------------ | ------------------------------------------ | --------------------------- |
| Vitest 5                       | `webmcp-testkit vitest`                    | `webmcp-testkit/vitest`     |
| Jest 30.5.1+（30.x）           | `webmcp-testkit jest @jest/globals expect` | `webmcp-testkit/jest`       |
| Mocha 12                       | `webmcp-testkit mocha`                     | `webmcp-testkit/mocha`      |
| Node.js Test Runner            | `webmcp-testkit @types/node`               | `webmcp-testkit/node`       |
| Bun 1.5+                       | `webmcp-testkit @types/bun@^1.5`           | `webmcp-testkit/bun`        |
| Rstest 1                       | `webmcp-testkit @rstest/core@^1`           | `webmcp-testkit/rstest`     |
| [Playwright 1.66.1](./browser) | `webmcp-testkit @playwright/test@1.66.1`   | `webmcp-testkit/playwright` |

运行器相关依赖均为可选 peer dependency，不会因为导入一个集成而加载另一个运行器。Jest 的 `expect` 提供 matcher 类型，请保持它和 `@jest/globals` 与 Jest 版本一致。Ajv 是默认集成共用的运行时依赖。Mocha 的 TypeScript 测试可另装 `@types/mocha`。

## 编写测试

将下面的测试保存为 `greet.test.ts`。

<!--@include: @/../README.zh-CN.md#快速开始-->

## 运行测试

```sh
pnpm exec vitest run greet.test.ts
```

两项断言分别检查问候语和无效输入错误。接下来可查看[运行器配置](./runners)或[购物车示例](./examples)。
