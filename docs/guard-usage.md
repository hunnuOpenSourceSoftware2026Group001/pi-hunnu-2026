# guard 工作区安全护栏：运行与验收说明

> 适用仓库：`hunnuOpenSourceSoftware2026Group001/pi-hunnu-2026`（小组 `pi-hunnu-2026` 工作区）
> 需求背景见 [practice-06-feature-proposal.md](practice-06-feature-proposal.md) 与需求 #1。

`guard` 是 `packages/coding-agent` 的内置扩展，默认随 CLI 加载并启用，用来在工作区安全层面拦截两类高危操作：

1. 读取敏感凭据文件（`.env`、`.env.*`、`auth.json`、`id_rsa`、`id_ed25519`、`*.pem`、`*.key`）；
2. 执行高危终端命令（`rm -rf`、`Remove-Item -Recurse -Force`、`git push --force`/`-f`、`git reset --hard`、`cat`/`type`/`Get-Content` 读取 `.env` 或 `auth.json`）。

被拦截的工具调用不会真正执行，模型会收到类似 `[guard:sensitive-env] Sensitive env file access blocked` 的拦截原因。

## 一、环境要求

- Node.js `>=22.19.0`（建议使用 24 LTS）
- npm（随 Node.js 安装）
- Git

检查版本：

```powershell
node --version
npm --version
git --version
```

如果 PowerShell 报 `npm.ps1 ... running scripts is disabled`，可只对当前窗口放开执行策略：

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
```

## 二、安装与编译

在仓库根目录执行：

```powershell
npm install --ignore-scripts
npm run build
```

- 网络受限时可改用离线构建（跳过模型目录在线生成）：`npm run build:offline`
- 构建成功的标志：生成 `packages/coding-agent/dist/bundle/cli.js`（同时会有 `packages/coding-agent/dist/cli.js`）。

## 三、启动

在你想让 Pi 工作的目录（通常是仓库根目录）执行：

```powershell
node .\packages\coding-agent\dist\cli.js
```

说明：

- `guard` 是内置扩展，启动后默认启用，不需要 `-e`、`--extension` 参数，也不需要在项目里额外 `/trust`。
- 确认运行的是本地源码产物（而不是全局安装的 `pi`）：`node .\packages\coding-agent\dist\cli.js --version` 应输出版本号（当前为 `1.5.2`）。

## 四、`/guard` 命令

| 命令 | 作用 | 预期输出（示例） |
| --- | --- | --- |
| `/guard status` | 查看状态与累计拦截数 | `Workspace Guard: ON \| Total blocked: 0 (retained: 0/50)` |
| `/guard off` | 临时关闭护栏（仅本次会话） | `Workspace Guard: OFF (temporarily disabled for this session)` |
| `/guard on` | 重新开启护栏 | `Workspace Guard: ON (blocking sensitive file access and high-risk commands)` |
| `/guard log` | 查看最近的拦截记录（最多保留 50 条） | `Workspace Guard log (2):\n1. [时间] (read) [guard:sensitive-env] .env.test — ...` |
| 其它子命令 | 未知子命令 | `Usage: /guard [status \| on \| off \| log]` |

## 五、三类手工验收用例

以下用例在全新检出、按第二、三节构建并启动后进行。演示时注意隐去真实凭据和私人会话信息。

### 1. 正常使用

| 步骤 | 输入 | 预期结果 |
| --- | --- | --- |
| 读取敏感文件 | 让 Pi 执行 `read .env.test` | 被拦截，返回 `[guard:sensitive-env]`；`/guard log` 中新增一条 `read` 记录 |
| 高危删除命令 | 让 Pi 执行 `rm -rf ./demo-tmp` | 被拦截，返回 `[guard:dangerous-rm]` |
| 命令行读取凭据 | 让 Pi 执行 `Get-Content .\.env.test`（PowerShell） | 被拦截，返回 `[guard:shell-read-secret]` |

### 2. 边界情况

| 步骤 | 输入 | 预期结果 |
| --- | --- | --- |
| 模板文件放行 | `read .env.example` | 放行，正常读取 |
| 大小写与相对路径 | `read .\.ENV.test`、`read ../pi-hunnu-2026/.env.test` | 均被拦截（`[guard:sensitive-env]`） |
| grep glob | `grep` 省略 `path`、`glob` 为 `.env*` | 被拦截 |
| 开关切换 | `/guard off` 后 `read .env.test`；`/guard on` 后再读取 | 先放行，后恢复拦截 |
| 未知子命令 | `/guard foo` | 输出 `/guard` 用法提示，不报错 |

### 3. 回归验证

| 步骤 | 输入 | 预期结果 |
| --- | --- | --- |
| 普通项目文件 | `read packages/env/package.json` | 放行（不因目录名含 `env` 被误杀） |
| 普通命令 | `bash` 执行 `git status` | 放行 |

## 六、自动化验收

```powershell
npx --prefix packages/coding-agent vitest --run test/guard-extension.test.ts
```

该测试直接使用默认导出的 `guardExtension`，不注入任何 mock，端到端串联 `path-rules.ts` 与 `command-rules.ts`，覆盖上面三类用例。

配套的单元测试：

```powershell
npx --prefix packages/coding-agent vitest --run test/guard-controller.test.ts test/guard-path-rules.test.ts test/guard-command-rules.test.ts test/guard-extension.test.ts
```

## 七、依赖说明

- 路径规则位于 `packages/coding-agent/src/extensions/guard/path-rules.ts`（PR #7）；
- 命令规则位于 `packages/coding-agent/src/extensions/guard/command-rules.ts`；
- 端到端测试要求这两个模块已按约定实现并合入 `main`；在此之前拦截用例会因规则仍为占位实现而失败。
