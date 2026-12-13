import type { GuardDecision } from "./types.ts";

const POWERSHELL_DELETE_COMMANDS = new Set(["rm", "remove-item", "ri", "del"]);
const READ_COMMANDS = new Set(["cat", "type", "get-content", "gc", "head", "tail"]);
const ENV_EXAMPLES = new Set([".env.example", ".env.sample", ".env.template"]);

/** Blocks direct destructive commands and shell reads of sensitive files. */
export function evaluateCommandToolCall(command: string | undefined): GuardDecision {
	for (const [executable, ...args] of readCommands(command ?? "")) {
		const name = executable
			.split(/[\\/]/)
			.pop()
			?.replace(/\.exe$/, "");
		const endOfOptions = args.indexOf("--");
		const options = endOfOptions === -1 ? args : args.slice(0, endOfOptions);

		if (name && POWERSHELL_DELETE_COMMANDS.has(name) && isForcedRecursiveDelete(name, options)) {
			return { blocked: true, ruleId: "dangerous-rm", reason: "Forced recursive deletion blocked" };
		}
		if (name === "git") {
			const [subcommand, ...flags] = options;
			if (subcommand === "push" && (flags.includes("--force") || flags.includes("-f"))) {
				return { blocked: true, ruleId: "dangerous-git", reason: "Forced Git push blocked" };
			}
			if (subcommand === "reset" && flags.includes("--hard")) {
				return { blocked: true, ruleId: "dangerous-git", reason: "Git hard reset blocked" };
			}
		}
		if (name && READ_COMMANDS.has(name) && args.some(isSecretPath)) {
			return { blocked: true, ruleId: "shell-read-secret", reason: "Shell read of a sensitive file blocked" };
		}
	}
	return { blocked: false };
}

function isForcedRecursiveDelete(name: string, options: string[]): boolean {
	if (options.includes("-recurse") && options.includes("-force")) return true;
	if (name !== "rm") return false;

	const shortFlags = options.filter((arg) => /^-[dfirv]+$/.test(arg)).join("");
	const recursive = shortFlags.includes("r") || options.includes("--recursive");
	const force = shortFlags.includes("f") || options.includes("--force");
	return recursive && force;
}

function* readCommands(command: string): Generator<[string, ...string[]]> {
	let words: string[] = [];
	// Split on unquoted shell operators and treat runs of horizontal whitespace as one separator.
	for (const [token] of command.matchAll(/#[^\r\n]*|\r?\n|[;&|]|(?:[^\s;&|'"]+|"[^"]*"|'[^']*')+/g)) {
		if (/^[;&|\r\n]/.test(token)) {
			const [first, ...args] = words;
			if (first !== undefined) yield [first, ...args];
			words = [];
		} else if (!token.startsWith("#")) {
			words.push(token.replace(/"([^"]*)"|'([^']*)'/g, "$1$2").toLowerCase());
		}
	}
	const [first, ...args] = words;
	if (first !== undefined) yield [first, ...args];
}

function isSecretPath(arg: string): boolean {
	const filename = arg.split(/[\\/]/).pop() ?? "";
	return (
		filename === "auth.json" || filename === ".env" || (filename.startsWith(".env.") && !ENV_EXAMPLES.has(filename))
	);
}
