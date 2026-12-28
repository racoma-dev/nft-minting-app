import { isSbtSoldOut } from "@/lib/sbt-supply";
import { describe, expect, it } from "vitest";

describe("SBT 完売判定", () => {
	it("remainingTotalSupply が未取得の間は完売にしない", () => {
		expect(isSbtSoldOut(null)).toBe(false);
	});

	it("remainingTotalSupply が残っている間は完売にしない", () => {
		expect(isSbtSoldOut(1)).toBe(false);
		expect(isSbtSoldOut(100)).toBe(false);
	});

	it("remainingTotalSupply が 0 以下なら完売にする", () => {
		expect(isSbtSoldOut(0)).toBe(true);
		expect(isSbtSoldOut(-1)).toBe(true);
	});
});
