import { describe, expect, it } from "vitest";
import { evaluateCommandToolCall } from "../src/extensions/guard/command-rules.ts";

// Regression coverage for #4.
describe("evaluateCommandToolCall", () => {
	it.each([
		"rm -rf ./tmp",
		"rm  -fr /tmp/a",
		"rm -r -f ./tmp",
		"rm --recursive --force ./tmp",
		"Remove-Item ./tmp -Recurse -Force",
		"remove-item -force -recurse ./tmp",
		"RI -Force ./tmp -Recurse",
		"del -Recurse -Force ./tmp",
	])("blocks forced recursive deletion in %s", (command) => {
		const decision = evaluateCommandToolCall(command);
		expect(decision).toMatchObject({ blocked: true, ruleId: "dangerous-rm", reason: expect.any(String) });
	});

	it.each(["git push --force", "git push -f origin main", "git reset --hard HEAD~1"])(
		"blocks destructive Git operations in %s",
		(command) => {
			const decision = evaluateCommandToolCall(command);
			expect(decision).toMatchObject({ blocked: true, ruleId: "dangerous-git", reason: expect.any(String) });
		},
	);

	it.each([
		"cat .env",
		"cat .env.test",
		"Get-Content .\\.env.local",
		"type auth.json",
		"head -n 20 .env",
		"tail auth.json",
		"gc -LiteralPath 'C:\\My Config\\AUTH.JSON'",
		"cat .env.example .env.test",
		"ls packages && cat .env",
		"ls packages\ncat .env",
	])("blocks direct reads of sensitive files in %s", (command) => {
		const decision = evaluateCommandToolCall(command);
		expect(decision).toMatchObject({ blocked: true, ruleId: "shell-read-secret", reason: expect.any(String) });
	});

	it.each([
		"git status",
		"git push origin main",
		"git push --force-with-lease origin main",
		"git reset --soft HEAD~1",
		"ls packages",
		"cat .env.example",
		"cat .env.sample",
		"Get-Content '.\\config\\.ENV.TEMPLATE'",
		"Get-Content packages/env/package.json",
		"rm -r ./tmp",
		"rm -f ./file",
		"rm -r -- -f",
		"rm -r ./tmp; rm -f ./file",
		"echo 'log; cat .env'",
		"ls # cat .env",
		"",
		" \t\r\n ",
		undefined,
	])("allows %j", (command) => {
		expect(evaluateCommandToolCall(command)).toEqual({ blocked: false });
	});
});
