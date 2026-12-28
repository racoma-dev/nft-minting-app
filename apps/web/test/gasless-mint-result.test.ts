import { isUncertainMintResultStatus } from "@/lib/gasless-mint-result";
import { describe, expect, it } from "vitest";

describe("Gasless mint 応答ステータス判定", () => {
	it("proxy / gateway 系の応答は結果不明として扱う", () => {
		expect(isUncertainMintResultStatus(408)).toBe(true);
		expect(isUncertainMintResultStatus(500)).toBe(true);
		expect(isUncertainMintResultStatus(502)).toBe(true);
		expect(isUncertainMintResultStatus(503, null)).toBe(true);
		expect(isUncertainMintResultStatus(503, { message: "Service Unavailable" })).toBe(true);
		expect(isUncertainMintResultStatus(504)).toBe(true);
		expect(isUncertainMintResultStatus(520)).toBe(true);
		expect(isUncertainMintResultStatus(524)).toBe(true);
	});

	it("確定・pending・既知の利用不可・通常の API エラーは結果不明にしない", () => {
		expect(isUncertainMintResultStatus(200)).toBe(false);
		expect(isUncertainMintResultStatus(202)).toBe(false);
		expect(isUncertainMintResultStatus(400)).toBe(false);
		expect(isUncertainMintResultStatus(429)).toBe(false);
		for (const message of [
			"Gasless mint is disabled",
			"Relayer is not configured",
			"Mint is unavailable",
		]) {
			expect(isUncertainMintResultStatus(503, { error: message, message })).toBe(false);
		}
	});
});
