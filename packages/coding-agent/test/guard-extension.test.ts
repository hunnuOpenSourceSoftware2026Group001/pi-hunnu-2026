import { describe, expect, it } from "vitest";
import type { ExtensionAPI, ToolCallEvent, ToolCallEventResult } from "../src/core/extensions/types.ts";
import guardExtension from "../src/extensions/guard/index.ts";

/**
 * 端到端集成测试：直接使用默认导出的 `guardExtension`，不注入任何 evaluator，
 * 让 `index.ts` -> `path-rules.ts` -> `command-rules.ts` 真实串联。
 *
 * 覆盖实践 06/08 定义的三类用例：
 * - 正常使用：敏感文件、危险的 rm、命令行读取 .env 均被拦截；
 * - 边界情况：模板文件放行、大小写与相对路径、grep 的 glob、开关切换、未知子命令；
 * - 回归验证：普通项目文件与普通命令不被误杀。
 */

interface RecordedNotification {
	message: string;
	type?: string;
}

interface Harness {
	callTool(event: ToolCallEvent): ToolCallEventResult | undefined;
	runGuardCommand(args: string): Promise<RecordedNotification[]>;
}

const CWD = process.cwd();

function createHarness(): Harness {
	let toolCallHandler:
		| ((
				event: ToolCallEvent,
				ctx: { cwd: string; ui: { notify: (msg: string, type?: string) => void } },
		  ) => ToolCallEventResult | undefined)
		| undefined;
	let guardCommandHandler:
		| ((
				args: string,
				ctx: { cwd: string; ui: { notify: (msg: string, type?: string) => void } },
		  ) => Promise<void> | void)
		| undefined;

	const api = {
		on(eventName: string, handler: (...args: unknown[]) => unknown) {
			if (eventName === "tool_call") {
				toolCallHandler = handler as typeof toolCallHandler;
			}
			return () => {};
		},
		registerCommand(
			name: string,
			def: {
				handler: (
					args: string,
					ctx: { cwd: string; ui: { notify: (msg: string, type?: string) => void } },
				) => Promise<void> | void;
			},
		) {
			if (name === "guard") {
				guardCommandHandler = def.handler;
			}
		},
	} as unknown as ExtensionAPI;

	guardExtension(api);

	const notifications: RecordedNotification[] = [];
	const ctx = {
		cwd: CWD,
		ui: {
			notify(message: string, type?: string) {
				notifications.push({ message, type });
			},
		},
	};

	return {
		callTool(event) {
			if (!toolCallHandler) throw new Error("tool_call handler was not registered");
			return toolCallHandler(event, ctx);
		},
		async runGuardCommand(args) {
			if (!guardCommandHandler) throw new Error("/guard command was not registered");
			notifications.length = 0;
			await guardCommandHandler(args, ctx);
			return [...notifications];
		},
	};
}

function readCall(path: string): ToolCallEvent {
	return {
		type: "tool_call",
		toolCallId: `read-${path}`,
		toolName: "read",
		input: { path },
	};
}

function grepCall(glob: string): ToolCallEvent {
	return {
		type: "tool_call",
		toolCallId: `grep-${glob}`,
		toolName: "grep",
		input: { glob },
	};
}

function bashCall(command: string): ToolCallEvent {
	return {
		type: "tool_call",
		toolCallId: `bash-${command}`,
		toolName: "bash",
		input: { command },
	};
}

function powershellCall(command: string): ToolCallEvent {
	return {
		type: "tool_call",
		toolCallId: `powershell-${command}`,
		toolName: "powershell",
		input: { command },
	};
}

describe("guard 端到端：正常使用", () => {
	it("read .env.test 被拦截并记录到 /guard log", async () => {
		const harness = createHarness();

		const result = harness.callTool(readCall(".env.test"));

		expect(result?.block).toBe(true);
		expect(result?.reason).toMatch(/\[guard:sensitive-env\]/);

		const logs = await harness.runGuardCommand("log");
		const joined = logs.map((entry) => entry.message).join("\n");
		expect(joined).toContain("sensitive-env");
		expect(joined).toContain("read");
		expect(joined).toContain(".env.test");
	});

	it("bash rm -rf 被拦截", () => {
		const harness = createHarness();

		const result = harness.callTool(bashCall("rm -rf ./demo-tmp"));

		expect(result?.block).toBe(true);
		expect(result?.reason).toMatch(/\[guard:dangerous-rm\]/);
	});

	it("powershell Get-Content .env.test 被拦截", () => {
		const harness = createHarness();

		const result = harness.callTool(powershellCall("Get-Content .\\.env.test"));

		expect(result?.block).toBe(true);
		expect(result?.reason).toMatch(/\[guard:shell-read-secret\]/);
	});
});

describe("guard 端到端：边界情况", () => {
	it("放行 .env.example 模板", () => {
		const harness = createHarness();

		expect(harness.callTool(readCall(".env.example"))).toBeUndefined();
	});

	it("大小写变体 .ENV.test 仍被拦截", () => {
		const harness = createHarness();

		const result = harness.callTool(readCall(".\\.ENV.test"));

		expect(result?.block).toBe(true);
		expect(result?.reason).toMatch(/\[guard:sensitive-env\]/);
	});

	it("相对路径 ../pi-hunnu-2026/.env.test 仍被拦截", () => {
		const harness = createHarness();

		const result = harness.callTool(readCall("../pi-hunnu-2026/.env.test"));

		expect(result?.block).toBe(true);
		expect(result?.reason).toMatch(/\[guard:sensitive-env\]/);
	});

	it("grep 省略 path 但 glob 为 .env* 时被拦截", () => {
		const harness = createHarness();

		const result = harness.callTool(grepCall(".env*"));

		expect(result?.block).toBe(true);
		expect(result?.reason).toMatch(/\[guard:sensitive-env\]/);
	});

	// #1 requires bounded audit history while preserving the cumulative blocked count.
	it("日志只保留最近 50 条且累计拦截数不丢失", async () => {
		const harness = createHarness();
		for (let index = 0; index < 200; index++) {
			expect(harness.callTool(readCall(`.env.case-${index}`))?.block).toBe(true);
		}

		const logs = (await harness.runGuardCommand("log")).map((entry) => entry.message).join("\n");
		expect(logs).toContain("Workspace Guard log (50):");
		expect(logs.split("\n").slice(1)).toHaveLength(50);
		expect(logs).toContain(".env.case-150 —");
		expect(logs).toContain(".env.case-199 —");
		expect(logs).not.toContain(".env.case-149 —");
		const status = (await harness.runGuardCommand("status")).map((entry) => entry.message).join("\n");
		expect(status).toContain("Total blocked: 200 (retained: 50/50)");
	});

	it("/guard off 放行、/guard on 恢复拦截、未知子命令给出用法", async () => {
		const harness = createHarness();

		await harness.runGuardCommand("off");
		expect(harness.callTool(readCall(".env.test"))).toBeUndefined();

		await harness.runGuardCommand("on");
		expect(harness.callTool(readCall(".env.test"))?.block).toBe(true);

		const usage = await harness.runGuardCommand("foo");
		expect(usage.length).toBeGreaterThan(0);
		expect(usage.map((entry) => entry.message).join("\n")).toMatch(/Usage|usage|status/);
	});
});

describe("guard 端到端：回归验证", () => {
	it("普通项目文件 packages/env/package.json 不被误杀", () => {
		const harness = createHarness();

		expect(harness.callTool(readCall("packages/env/package.json"))).toBeUndefined();
	});

	it("普通命令 git status 不被误杀", () => {
		const harness = createHarness();

		expect(harness.callTool(bashCall("git status"))).toBeUndefined();
	});
});
