# 开发指南

## 配置工作区

使用 Node.js `^22.18.0 || ^24.11.0 || >=26.0.0`和 pnpm 12.30.1。运行完整测试和包验证还需安装 Bun 1.5.0。以下命令均在仓库根目录执行。

```sh
pnpm install --frozen-lockfile
pnpm build
```

测试通过包的公开入口加载构建产物。修改源码后，先重新构建，再单独运行测试、静态检查或类型检查。开发期间可以运行 `pnpm dev`，让 tsdown 在文件变化时重新生成 ESM 和类型声明。

## 验证改动

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

运行 `pnpm format` 可自动格式化文件。单独验证某个运行器时，使用 `pnpm test:vitest`、`pnpm test:jest`、`pnpm test:mocha`、`pnpm test:node`、`pnpm test:bun` 或 `pnpm test:rstest`。各适配器的测试代码见[运行器示例](../guide/examples)。

执行 `pnpm exec playwright install chromium` 和 `pnpm test:playwright` 运行独立的[浏览器测试](../guide/browser)。CI 在 Linux 上运行该套件。

## 验证发布包

`pnpm test:package` 在独立的消费项目中检查打包文件、各入口的依赖和公开类型声明，并验证核心模块可以在未安装测试运行器的环境中加载。测试会主动触发未完成调用、断言失败和运行器超时，检查诊断信息与资源清理结果。

提交评审前运行 `pnpm release:check`。该命令依次检查格式、构建包、执行静态检查和类型检查、运行六套测试并验证发布包。CI 在 Linux、macOS 和 Windows 上分别使用 Node.js 22、24 和 26 运行测试。

## 维护文档

```sh
pnpm docs:dev
pnpm docs:build
pnpm docs:preview
```

英文页面按主题放在 `docs/guide/`、`docs/api/` 和 `docs/contributing/`，中文页面放在 `docs/zh/` 下的对应目录。两个版本使用相同的相对路径，并在 `docs/.vitepress/config.ts` 中同步更新导航。快速开始页面引用对应语言的 README 测试代码，示例页面直接引用 `examples/` 中的文件。

预览前需单独构建文档站。将 Vercel 项目的 Root Directory 设为 `docs`，并允许构建时访问该目录以外的文件，以便 VitePress 读取两份 README、`examples/` 和 `tests/setup.ts`。[部署配置](https://github.com/ntnyq/webmcp-testkit/blob/main/docs/vercel.json) 在 `docs/` 下执行 `pnpm run build`，发布目录为 `.vitepress/dist`。
