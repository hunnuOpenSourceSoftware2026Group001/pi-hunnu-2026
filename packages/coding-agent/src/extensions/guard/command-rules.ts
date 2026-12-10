import type { GuardDecision } from "./types.ts";

/**
 * 高危终端命令与命令行读敏感文件拦截规则（占位实现）。
 * TODO(组员 3 / 任务 3): 拦截 bash / powershell 中的 rm -rf、Remove-Item -Recurse -Force、
 * git push --force / -f、git reset --hard，以及 cat / type / Get-Content 读取 .env 或 auth.json。
 */
export function evaluateCommandToolCall(_command: string | undefined): GuardDecision {
	return { blocked: false };
}
