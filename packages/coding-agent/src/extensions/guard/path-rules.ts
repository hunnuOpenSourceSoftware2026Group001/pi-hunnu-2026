import type { GuardDecision } from "./types.ts";

/**
 * 敏感文件路径识别与白名单规则（占位实现）。
 * TODO(组员 2 / 任务 2): 使用 path.resolve(cwd, rawPath) 规范化路径后，
 * 拦截 .env / .env.*、auth.json、id_rsa / id_ed25519 / *.pem / *.key，
 * 并显式放行 .env.example / .env.sample / .env.template 与普通项目文件。
 */
export function evaluatePathToolCall(_rawPath: string | undefined, _cwd: string): GuardDecision {
	return { blocked: false };
}
