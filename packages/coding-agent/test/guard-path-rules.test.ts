import { describe, expect, it } from "vitest";
import { evaluatePathToolCall } from "../src/extensions/guard/path-rules.ts";

const cwd = "D:/Study/pi-hunnu-2026";

describe("evaluatePathToolCall - sensitive env files", () => {
	it("blocks .env and variants including Windows casing and relative paths", () => {
		for (const raw of [
			".env",
			".env.local",
			".env.test",
			".\\.ENV.test",
			"../pi-hunnu-2026/.env.test",
		]) {
			expect(evaluatePathToolCall(raw, cwd)).toMatchObject({
				blocked: true,
				ruleId: "sensitive-env",
			});
		}
	});

	it("blocks .env* glob patterns used by grep", () => {
		for (const raw of [".env*", "**/.env.*"]) {
			expect(evaluatePathToolCall(raw, cwd)).toMatchObject({
				blocked: true,
				ruleId: "sensitive-env",
			});
		}
	});
});

describe("evaluatePathToolCall - auth and key files", () => {
	it("blocks auth.json at any location", () => {
		for (const raw of ["auth.json", "C:\\Users\\demo\\.pi\\agent\\auth.json", "config/auth.json"]) {
			expect(evaluatePathToolCall(raw, cwd)).toMatchObject({
				blocked: true,
				ruleId: "sensitive-auth",
			});
		}
	});

	it("blocks private keys and certificates", () => {
		for (const raw of [
			"id_rsa",
			"id_ed25519",
			"certs/server.pem",
			"secrets/private.key",
			"CERTS/SERVER.PEM",
		]) {
			expect(evaluatePathToolCall(raw, cwd)).toMatchObject({
				blocked: true,
				ruleId: "sensitive-key",
			});
		}
	});
});

describe("evaluatePathToolCall - allowlist", () => {
	it("allows env templates and ordinary files", () => {
		for (const raw of [
			".env.example",
			".env.sample",
			".env.template",
			".ENV.EXAMPLE",
			"packages/env/package.json",
			"src/env.ts",
			"README.md",
		]) {
			expect(evaluatePathToolCall(raw, cwd)).toEqual({ blocked: false });
		}
	});

	it("allows empty and missing input", () => {
		expect(evaluatePathToolCall("", cwd)).toEqual({ blocked: false });
		expect(evaluatePathToolCall("   ", cwd)).toEqual({ blocked: false });
		expect(evaluatePathToolCall(undefined, cwd)).toEqual({ blocked: false });
	});
});
