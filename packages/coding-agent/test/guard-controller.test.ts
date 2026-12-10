import { describe, expect, it } from "vitest";
import type { ExtensionAPI, ToolCallEvent, ToolCallEventResult } from "../src/core/extensions/types.ts";
import { createGuardExtension } from "../src/extensions/guard/index.ts";
import type { GuardDecision } from "../src/extensions/guard/types.ts";

interface RecordedNotification {
	message: string;
	type?: string;
}

function createMockHarness(evaluators?: {
	evaluatePath?: (rawPath: string | undefined, cwd: string) => GuardDecision;
	evaluateCommand?: (command: string | undefined) => GuardDecision;
}) {
	let toolCallHandler: ((event: ToolCallEvent, ctx: { cwd: string }) => ToolCallEventResult | undefined) | undefined;
	let guardCommandHandler:
		| ((args: string, ctx: { ui: { notify: (msg: string, type?: string) => void } }) => Promise<void> | void)
		| undefined;
	const notifications: RecordedNotification[] = [];

	const api = {
		on(eventName: string, handler: (...args: unknown[]) => unknown) {
			if (eventName === "tool_call") {
				toolCallHandler = handler as typeof toolCallHandler;
			}
		},
		registerCommand(
			name: string,
			def: {
				handler: (
					args: string,
					ctx: { ui: { notify: (msg: string, type?: string) => void } },
				) => Promise<void> | void;
			},
		) {
			if (name === "guard") {
				guardCommandHandler = def.handler;
			}
		},
	} as unknown as ExtensionAPI;

	const extension = createGuardExtension(evaluators);
	extension(api);

	return {
		callTool(event: ToolCallEvent, cwd = "/workspace"): ToolCallEventResult | undefined {
			if (!toolCallHandler) throw new Error("tool_call handler was not registered");
			return toolCallHandler(event, { cwd });
		},
		async runGuardCommand(args: string): Promise<RecordedNotification[]> {
			if (!guardCommandHandler) throw new Error("/guard command was not registered");
			notifications.length = 0;
			await guardCommandHandler(args, {
				ui: {
					notify(message: string, type?: string) {
						notifications.push({ message, type });
					},
				},
			});
			return [...notifications];
		},
	};
}

describe("guard extension controller", () => {
	it("blocks matching path tool calls and records an audit entry", async () => {
		const harness = createMockHarness({
			evaluatePath: (rawPath) =>
				rawPath?.includes(".env.test")
					? { blocked: true, ruleId: "sensitive-env", reason: "Sensitive env file access blocked" }
					: { blocked: false },
			evaluateCommand: () => ({ blocked: false }),
		});

		const result = harness.callTool({
			type: "tool_call",
			toolCallId: "tc-1",
			toolName: "read",
			input: { path: ".env.test" },
		});

		expect(result).toEqual({
			block: true,
			reason: "[guard:sensitive-env] Sensitive env file access blocked",
		});

		const logs = await harness.runGuardCommand("log");
		expect(logs).toHaveLength(1);
		expect(logs[0].message).toContain("sensitive-env");
		expect(logs[0].message).toContain("read");
		expect(logs[0].message).toContain(".env.test");
	});

	it("blocks matching bash and powershell tool calls", () => {
		const harness = createMockHarness({
			evaluatePath: () => ({ blocked: false }),
			evaluateCommand: (cmd) =>
				cmd?.includes("rm -rf")
					? { blocked: true, ruleId: "dangerous-rm", reason: "Destructive delete blocked" }
					: { blocked: false },
		});

		const bashRes = harness.callTool({
			type: "tool_call",
			toolCallId: "tc-2",
			toolName: "bash",
			input: { command: "rm -rf ./tmp" },
		});
		expect(bashRes).toEqual({
			block: true,
			reason: "[guard:dangerous-rm] Destructive delete blocked",
		});

		const psRes = harness.callTool({
			type: "tool_call",
			toolCallId: "tc-3",
			toolName: "powershell",
			input: { command: "rm -rf ./tmp" },
		});
		expect(psRes).toEqual({
			block: true,
			reason: "[guard:dangerous-rm] Destructive delete blocked",
		});
	});

	it("allows safe tool calls by returning undefined", () => {
		const harness = createMockHarness({
			evaluatePath: () => ({ blocked: false }),
			evaluateCommand: () => ({ blocked: false }),
		});

		const res = harness.callTool({
			type: "tool_call",
			toolCallId: "tc-4",
			toolName: "read",
			input: { path: "packages/env/package.json" },
		});
		expect(res).toBeUndefined();
	});

	it("toggles blocking via /guard off and /guard on and reports status", async () => {
		const harness = createMockHarness({
			evaluatePath: () => ({ blocked: true, ruleId: "sensitive-env", reason: "Blocked" }),
			evaluateCommand: () => ({ blocked: false }),
		});

		const statusOn = await harness.runGuardCommand("");
		expect(statusOn[0].message).toContain("ON");

		const offNotes = await harness.runGuardCommand("off");
		expect(offNotes[0].message).toContain("OFF");
		expect(
			harness.callTool({
				type: "tool_call",
				toolCallId: "tc-5",
				toolName: "read",
				input: { path: ".env.test" },
			}),
		).toBeUndefined();

		const onNotes = await harness.runGuardCommand("on");
		expect(onNotes[0].message).toContain("ON");
		expect(
			harness.callTool({
				type: "tool_call",
				toolCallId: "tc-6",
				toolName: "read",
				input: { path: ".env.test" },
			})?.block,
		).toBe(true);
	});

	it("handles empty /guard log and unknown subcommands cleanly", async () => {
		const harness = createMockHarness({
			evaluatePath: () => ({ blocked: false }),
			evaluateCommand: () => ({ blocked: false }),
		});

		const emptyLog = await harness.runGuardCommand("log");
		expect(emptyLog[0].message).toContain("0");

		const unknown = await harness.runGuardCommand("unknown-arg");
		expect(unknown[0].message).toContain("/guard");
	});

	it("caps the audit log at 50 entries", async () => {
		const harness = createMockHarness({
			evaluatePath: (p) => ({ blocked: true, ruleId: "sensitive-env", reason: `Blocked ${p}` }),
			evaluateCommand: () => ({ blocked: false }),
		});

		for (let i = 1; i <= 60; i++) {
			harness.callTool({
				type: "tool_call",
				toolCallId: `tc-${i}`,
				toolName: "read",
				input: { path: `.env.${i}` },
			});
		}

		const status = await harness.runGuardCommand("status");
		expect(status[0].message).toContain("60");
		expect(status[0].message).toContain("50/50");
		const logs = await harness.runGuardCommand("log");
		expect(logs[0].message).not.toContain(".env.10 ");
		expect(logs[0].message).toContain(".env.11");
		expect(logs[0].message).toContain(".env.60");
	});

	it("evaluates grep glob parameter when path is omitted", () => {
		const harness = createMockHarness({
			evaluatePath: (rawPath) =>
				rawPath?.includes(".env")
					? { blocked: true, ruleId: "sensitive-env", reason: "Sensitive glob blocked" }
					: { blocked: false },
			evaluateCommand: () => ({ blocked: false }),
		});

		const res = harness.callTool({
			type: "tool_call",
			toolCallId: "tc-grep-glob",
			toolName: "grep",
			input: { pattern: "SECRET", glob: ".env*" },
		});
		expect(res).toEqual({
			block: true,
			reason: "[guard:sensitive-env] Sensitive glob blocked",
		});
	});

	it("safely narrows missing or non-string event.input fields without throwing", () => {
		const seenPaths: Array<string | undefined> = [];
		const seenCommands: Array<string | undefined> = [];
		const harness = createMockHarness({
			evaluatePath: (rawPath) => {
				seenPaths.push(rawPath);
				return { blocked: false };
			},
			evaluateCommand: (command) => {
				seenCommands.push(command);
				return { blocked: false };
			},
		});

		expect(
			harness.callTool({
				type: "tool_call",
				toolCallId: "tc-malformed-1",
				toolName: "read",
				input: null as unknown as { path: string },
			}),
		).toBeUndefined();
		expect(
			harness.callTool({
				type: "tool_call",
				toolCallId: "tc-malformed-2",
				toolName: "bash",
				input: { command: 12345 as unknown as string },
			}),
		).toBeUndefined();

		expect(seenPaths).toEqual([undefined]);
		expect(seenCommands).toEqual([undefined]);
	});
});
