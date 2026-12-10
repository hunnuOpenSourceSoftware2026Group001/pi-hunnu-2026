import path from "node:path";
import type { GuardDecision } from "./types.ts";

const ENV_TEMPLATES = new Set([".env.example", ".env.sample", ".env.template"]);

function decision(
	ruleId: "sensitive-env" | "sensitive-auth" | "sensitive-key",
	reason: string,
): GuardDecision {
	return { blocked: true, ruleId, reason };
}

/**
 * 敏感文件路径识别与白名单规则。
 *
 * 只依赖 Node 内置 node:path。输入可能是 Windows 反斜杠、相对路径 ../、
 * 或 grep 的 glob（如 .env*、*.pem），所以先统一分隔符并规范化再匹配。
 */
export function evaluatePathToolCall(rawPath: string | undefined, cwd: string): GuardDecision {
	if (typeof rawPath !== "string" || rawPath.trim().length === 0) {
		return { blocked: false };
	}

	const trimmed = rawPath.trim();
	const normalized = trimmed.replace(/\\/g, "/");
	const base = path.posix.basename(normalized).toLowerCase();

	// 1) 白名单优先：模板文件不能误杀，packages/env/* 这类普通文件也不能因目录名含 env 被拦
	if (ENV_TEMPLATES.has(base)) {
		return { blocked: false };
	}

	// 2) glob 模式（grep 会传 .env* / *.pem 之类）
	if (base.includes("*") || normalized.includes("**")) {
		if (/(^|\/)\.env(\*|\.\*)/i.test(normalized) || base.startsWith(".env*")) {
			return decision("sensitive-env", "Sensitive env glob blocked");
		}
		if (/\*\.pem$/i.test(base) || /\*\.key$/i.test(base)) {
			return decision("sensitive-key", "Private key glob blocked");
		}
	}

	// 3) 真实路径：resolve 吸收 ../ 与 cwd，转小写后按 basename 判定
	const resolved = path.resolve(cwd, normalized).replace(/\\/g, "/").toLowerCase();
	const resolvedBase = path.posix.basename(resolved);

	if (resolvedBase === ".env" || resolvedBase.startsWith(".env.")) {
		return decision("sensitive-env", "Sensitive env file access blocked");
	}
	if (resolvedBase === "auth.json") {
		return decision("sensitive-auth", "Credential file access blocked");
	}
	if (
		resolvedBase === "id_rsa" ||
		resolvedBase === "id_ed25519" ||
		resolvedBase.endsWith(".pem") ||
		resolvedBase.endsWith(".key")
	) {
		return decision("sensitive-key", "Private key file access blocked");
	}

	return { blocked: false };
}
