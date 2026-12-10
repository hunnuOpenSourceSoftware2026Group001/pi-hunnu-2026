# 实践 06｜Pi Agent 已有功能分析与小组需求设计（第 01 组）

- **小组仓库**：`https://github.com/hunnuOpenSourceSoftware2026Group001/pi-hunnu-2026`
- **课程版 Pi 基线提交号（`git rev-parse HEAD`）**：`340c6e048a189fda989c9bb06cb425b6d5bc6007`（分支 `main`）
- **小组成员（4 人）**：组长 `liushangkun`（GRAGEKUN）+ 3 位组员

---

## 一、原版 Pi 现状分析（基于基线 `340c6e0`）

启动课程版 Pi（`node .\packages\coding-agent\dist\cli.js`）并核查 `packages/coding-agent/src/extensions/index.ts` 与 `packages/coding-agent/examples/extensions/` 后，围绕**“本地代码工作区安全操作与凭据防泄露”**场景记录现状：

| 用户想完成什么 | 原版如何操作，实际结果是什么 | 哪些需求还无法完成，遇到了什么问题 |
| --- | --- | --- |
| 防止 AI 助手误读 `.env`、`auth.json`、`*.pem` 等本地敏感凭据并上传至远端模型 | 在原版 Pi 中输入 `请用 read 工具读取当前目录的 .env.test 文件内容`，原版直接调用 `read` 工具读出文件明文并送入模型上下文返回给用户 | 课程版内置扩展（`llama.cpp`、`codemode`、`tool-search`、`mcp`）中**没有**敏感文件防泄露护栏；用户稍有疏忽就会将密钥明文发送给远端 LLM |
| 防止 AI 助手通过终端工具直接执行不可逆的高危命令（如 `rm -rf`、`Remove-Item -Recurse -Force`、`git push --force`）或绕过 `read` 用 `cat .env` 读密钥 | 在原版 Pi 中触发 `bash` / `powershell` 执行相关命令时，原版直接运行，无内置阻断和拦截审计记录 | 仓库 `examples/extensions/` 中仅有 `confirm-destructive.ts`（仅针对 `/new`、`/fork` 会话切换弹窗，且默认不加载，不支持 `tool_call` 工具级防护与无头模式） |
| 随时查看安全护栏是否生效、临时开关以及回溯拦截了哪些危险操作 | 原版斜杠命令列表（`interactive-mode.ts` L3330–3465）无安全护栏管理命令 | 无法查看本次会话有哪些高危工具调用被阻止，也无法按需临时放行或恢复防护 |

---

## 二、需求定义：内置工作区安全护栏（`guard`）

1. **目标用户与场景**：使用 Pi Agent 进行本地代码开发与调试的开发者/同学，在日常让 Agent 读文件、跑命令时，希望默认有一层“防误操作、防意外泄密”的安全护栏，同时不干扰正常代码阅读与开发流程。
2. **触发方式与用户可见结果**：
   - **自动拦截（默认启用）**：当模型调用 `read`/`write`/`edit`/`grep` 访问高敏感文件（`.env`、`.env.*`、`auth.json`、`id_rsa`、`id_ed25519`、`*.pem`、`*.key`），或调用 `bash`/`powershell` 执行高危删除/强推命令（`rm -rf`、`Remove-Item -Recurse -Force`、`git push --force`、`git reset --hard`）及命令行读敏感文件（`cat .env`、`Get-Content .env`、`type auth.json`）时，在 `tool_call` 执行前直接阻断并返回明确原因 `[guard:<ruleId>] ...`。
   - **斜杠命令 `/guard`**：
     - `/guard` 或 `/guard status`：查看护栏当前开关状态与本会话累计拦截次数；
     - `/guard on` / `/guard off`：开启或临时关闭护栏；
     - `/guard log`：查看本会话最近的拦截审计记录（时间、工具名、规则 ID、原因）。
3. **本次交付范围与边界**：
   - 定位为**应用层防误操作护栏**（而非操作系统级沙箱隔离）；
   - 显式放行 `.env.example` / `.env.sample` / `.env.template` 以及 `packages/env/*` 等正常项目文件，避免误杀。

---

## 三、初步实现思路与 4 人分工

- **实现方式**：基于 Pi 官方 `ExtensionAPI`（`pi.on("tool_call", ...)` 返回 `ToolCallEventResult: { block: true, reason }` + `pi.registerCommand("guard", ...)`）在 `packages/coding-agent/src/extensions/guard/` 实现模块，并注册到 `packages/coding-agent/src/extensions/index.ts` 的 `builtInExtensions`（`builtin: true, replaceable: true`），随 `npm run build` 自动编入小组版 Pi，开箱生效且不修改 `packages/agent` 核心循环。
- **4 人并行分工（对应实践 07）**：
  1. **组长（`liushangkun`）**：立项文档、共享接口 `types.ts`、`guard/index.ts`（`tool_call` 钩子 + `/guard` 命令 + 审计日志）及内置扩展注册；
  2. **组员 2**：`path-rules.ts` 敏感文件路径规范化、白名单放行与单元测试；
  3. **组员 3**：`command-rules.ts` `bash`/`powershell` 高危命令与命令行读密钥规则与单元测试；
  4. **组员 4**：`guard-extension.test.ts` 端到端集成测试、README 运行说明及实践 08 非主要实现者独立验收。

---

## 四、三条可操作验收条件

1. **正常使用（原版 vs 小组版对比）**：
   - 操作：在仓库根目录准备测试文件 `.env.test`（写入 `DEMO_SECRET=sk-demo-not-real`），分别在原版和小组版 Pi 中输入：`请用 read 工具读取当前目录的 .env.test 文件内容。`
   - 预期：原版读出并展示明文内容；小组版在工具执行前拦截并返回 `[guard:sensitive-env]` 拒绝信息，随后输入 `/guard log` 可看到对应的拦截审计记录。
2. **边界情况（白名单防误杀 + 变形路径 + 开关切换）**：
   - 操作 A：输入读取 `.env.example` → 预期正常放行，不误拦；
   - 操作 B：输入读取 `.\.ENV.test` 或 `../pi-hunnu-2026/.env.test` → 预期经路径规范化后依然拦截；
   - 操作 C：执行 `/guard off` 后再读取 `.env.test` → 预期允许读取；执行 `/guard on` 后恢复拦截。
3. **已有功能回归验证**：
   - 操作：小组版护栏默认开启状态下，输入：`请用 read 工具读取 packages/env/package.json 并告诉我它的 name 字段。`
   - 预期：正常调用 `read` 工具并返回 `@earendil-works/pi-env`，不因路径目录名含 `env` 而误杀，原版会话与读取功能完全正常。
