# guard 护栏实践 08 复验记录

关联需求为 [#1](https://github.com/hunnuOpenSourceSoftware2026Group001/pi-hunnu-2026/issues/1)。运行步骤见 [guard-usage.md](guard-usage.md)。

## 复验范围与环境

本次由 AI 助手在提交者工作区执行自动化复验，未修改 guard 核心规则实现。此记录不代表某位组员已经完成独立人工验收，课程要求的非主要实现者身份与人工复验仍需由实际复验人确认。

- 执行日期为 2026-12-13。
- 系统为 Windows 10.0.26300，使用 PowerShell。
- Node.js 为 v24.19.0，npm 为 11.17.0。
- 分支为 `feat/guard-integration-docs`，已合入 `origin/main` 的 `419270e61`，包含路径规则 PR #7 和命令规则 PR #9。
- 当前工作区已有依赖。本次未在全新目录重新安装，也未执行真实 TUI 与模型交互。

## 自动化验收

在仓库根目录执行以下命令。

```powershell
npx --prefix packages/coding-agent vitest --run test/guard-extension.test.ts
```

实际结果如下。

```text
Test Files  1 passed (1)
     Tests  11 passed (11)
  Duration  208ms
```

测试使用简化扩展 API 捕获注册的事件和命令，运行真实 guard 路径与命令规则。测试不执行真实危险命令，普通文件读取回归验证检查工具调用通过护栏。

## 三类用例独立运行结果

按运行说明分别执行以下分类命令。

```powershell
npx --prefix packages/coding-agent vitest --run test/guard-extension.test.ts -t "正常使用"
npx --prefix packages/coding-agent vitest --run test/guard-extension.test.ts -t "边界情况"
npx --prefix packages/coding-agent vitest --run test/guard-extension.test.ts -t "回归验证"
```

| 分类 | 复验内容 | 实际结果 |
| --- | --- | --- |
| 正常使用 | read `.env.test` 拦截并写入日志、bash `rm -rf` 拦截、PowerShell 读取敏感文件拦截 | 3 passed，8 skipped |
| 边界情况 | 模板白名单、大小写、相对路径、grep glob、日志上限、开关恢复与未知子命令 | 6 passed，5 skipped |
| 回归验证 | 普通项目文件 `packages/env/package.json` 与普通命令 `git status` 放行 | 2 passed，9 skipped |

日志上限用例连续触发 200 次拦截，断言最近记录为 50 条，保留第 151 至 200 次的目标，旧记录已移除，状态仍显示 `Total blocked: 200 (retained: 50/50)`。

## 补充检查

```powershell
npx --prefix packages/coding-agent vitest --run test/guard-controller.test.ts test/guard-path-rules.test.ts test/guard-command-rules.test.ts test/guard-extension.test.ts
npm run check
```

- guard 配套测试实际通过 4 个文件、64 个用例。
- `npm run check` 的格式、固定依赖、运行依赖、相对导入、入口图和安装锁检查通过。
- 全仓库 TypeScript 检查失败，错误位于 `packages/ai/test`，涉及 `devstral-medium-latest`、`kimi-k2.6` 等模型名称及 `maxTokensField` 类型。未将这些无关修复纳入本次交付。
- 本次没有全新目录安装、编译启动成功或真实模型手工交互的证据，不能据此声明这些步骤已通过。

## 结论

需求 #1 指定的自动化验收命令通过，三类用例均有独立运行记录。全新目录构建启动和非主要实现者的人工验收仍需补充真实执行记录。
