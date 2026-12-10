import {
	type ExtensionAPI,
	type ExtensionFactory,
	isToolCallEventType,
	type ToolCallEvent,
	type ToolCallEventResult,
} from "../../core/extensions/types.ts";
import { evaluateCommandToolCall } from "./command-rules.ts";
import { evaluatePathToolCall } from "./path-rules.ts";
import type { GuardAuditEntry, GuardDecision, GuardState } from "./types.ts";

export interface GuardEvaluators {
	evaluatePath?: (rawPath: string | undefined, cwd: string) => GuardDecision;
	evaluateCommand?: (command: string | undefined) => GuardDecision;
}

const DEFAULT_MAX_LOG_ENTRIES = 50;
const GUARD_SUBCOMMANDS = [
	{ value: "status", label: "status — Show guard status and blocked count" },
	{ value: "on", label: "on — Enable workspace safety guard" },
	{ value: "off", label: "off — Temporarily disable workspace safety guard" },
	{ value: "log", label: "log — Show recent blocked tool calls" },
];

function evaluateEvent(
	event: ToolCallEvent,
	cwd: string,
	evaluatePath: (rawPath: string | undefined, cwd: string) => GuardDecision,
	evaluateCommand: (command: string | undefined) => GuardDecision,
): { decision: GuardDecision; target: string } | undefined {
	if (
		isToolCallEventType("read", event) ||
		isToolCallEventType("write", event) ||
		isToolCallEventType("edit", event) ||
		isToolCallEventType("grep", event)
	) {
		const rawPath = typeof event.input?.path === "string" ? event.input.path : undefined;
		const pathDecision = evaluatePath(rawPath, cwd);
		if (pathDecision.blocked) {
			return { decision: pathDecision, target: rawPath ?? "" };
		}
		if (isToolCallEventType("grep", event)) {
			const rawGlob = typeof event.input?.glob === "string" ? event.input.glob : undefined;
			if (rawGlob) {
				const globDecision = evaluatePath(rawGlob, cwd);
				if (globDecision.blocked) {
					return { decision: globDecision, target: rawGlob };
				}
			}
		}
		return { decision: pathDecision, target: rawPath ?? "" };
	}

	if (isToolCallEventType("bash", event) || isToolCallEventType("powershell", event)) {
		const rawCommand = typeof event.input?.command === "string" ? event.input.command : undefined;
		return { decision: evaluateCommand(rawCommand), target: rawCommand ?? "" };
	}

	return undefined;
}

function recordAudit(state: GuardState, entry: GuardAuditEntry): void {
	state.auditLog.push(entry);
	if (state.auditLog.length > state.maxLogEntries) {
		state.auditLog.splice(0, state.auditLog.length - state.maxLogEntries);
	}
}

export function createGuardExtension(evaluators: GuardEvaluators = {}): ExtensionFactory {
	const evaluatePath = evaluators.evaluatePath ?? evaluatePathToolCall;
	const evaluateCommand = evaluators.evaluateCommand ?? evaluateCommandToolCall;

	return function guardExtension(pi: ExtensionAPI): void {
		const state: GuardState = {
			enabled: true,
			blockedCount: 0,
			auditLog: [],
			maxLogEntries: DEFAULT_MAX_LOG_ENTRIES,
		};

		pi.on("tool_call", (event, ctx): ToolCallEventResult | undefined => {
			if (!state.enabled) {
				return undefined;
			}

			const evaluated = evaluateEvent(event, ctx.cwd, evaluatePath, evaluateCommand);
			if (!evaluated || !evaluated.decision.blocked) {
				return undefined;
			}

			state.blockedCount += 1;
			const reason = evaluated.decision.reason ?? "Blocked by workspace safety guard";
			recordAudit(state, {
				timestamp: new Date().toISOString(),
				toolName: event.toolName,
				ruleId: evaluated.decision.ruleId,
				target: evaluated.target,
				reason,
			});

			return {
				block: true,
				reason: `[guard:${evaluated.decision.ruleId}] ${reason}`,
			};
		});

		pi.registerCommand("guard", {
			description: "Manage workspace safety guard (status | on | off | log)",
			getArgumentCompletions: (prefix) => {
				const trimmed = prefix.trim().toLowerCase();
				const matches = GUARD_SUBCOMMANDS.filter((item) => item.value.startsWith(trimmed));
				return matches.length > 0 ? matches : null;
			},
			handler: async (args, ctx) => {
				const sub = args.trim().toLowerCase();
				if (sub === "" || sub === "status") {
					const statusText = state.enabled ? "ON" : "OFF";
					ctx.ui.notify(
						`Workspace Guard: ${statusText} | Total blocked: ${state.blockedCount} (retained: ${state.auditLog.length}/${state.maxLogEntries})`,
						"info",
					);
					return;
				}

				if (sub === "on") {
					state.enabled = true;
					ctx.ui.notify("Workspace Guard: ON (blocking sensitive file access and high-risk commands)", "info");
					return;
				}

				if (sub === "off") {
					state.enabled = false;
					ctx.ui.notify("Workspace Guard: OFF (temporarily disabled for this session)", "warning");
					return;
				}

				if (sub === "log") {
					if (state.auditLog.length === 0) {
						ctx.ui.notify("Workspace Guard log: 0 blocked tool calls in this session.", "info");
						return;
					}
					const lines = state.auditLog.map(
						(entry, idx) =>
							`${idx + 1}. [${entry.timestamp}] (${entry.toolName}) [guard:${entry.ruleId}] ${entry.target} — ${entry.reason}`,
					);
					ctx.ui.notify(`Workspace Guard log (${state.auditLog.length}):\n${lines.join("\n")}`, "info");
					return;
				}

				ctx.ui.notify("Usage: /guard [status | on | off | log]", "warning");
			},
		});
	};
}

const guardExtension: ExtensionFactory = createGuardExtension();
export default guardExtension;
