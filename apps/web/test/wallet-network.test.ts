import {
	WalletNetworkAbortError,
	WalletNetworkTimeoutError,
	switchNetworkAndWait,
} from "@/lib/wallet-network";
import { describe, expect, it, vi } from "vitest";

function delay(ms: number) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("switchNetworkAndWait", () => {
	it("初回確認が対象チェーンなら switchNetwork を呼ばない", async () => {
		const switchNetwork = vi.fn().mockResolvedValue(undefined);
		const getCurrentChainId = vi.fn().mockResolvedValue(11155111n);

		await expect(
			switchNetworkAndWait({
				targetChainId: "11155111",
				switchNetwork,
				getCurrentChainId,
			}),
		).resolves.toBe(false);
		expect(switchNetwork).not.toHaveBeenCalled();
		expect(getCurrentChainId).toHaveBeenCalledTimes(1);
	});

	it("初回確認が対象外なら切り替え後に対象チェーンを確認して完了する", async () => {
		const switchNetwork = vi.fn().mockResolvedValue(undefined);
		const getCurrentChainId = vi
			.fn()
			.mockResolvedValueOnce(1n)
			.mockResolvedValueOnce(11155111n);

		await expect(
			switchNetworkAndWait({
				targetChainId: 11155111,
				switchNetwork,
				getCurrentChainId,
			}),
		).resolves.toBe(true);
		expect(switchNetwork).toHaveBeenCalledTimes(1);
		expect(getCurrentChainId).toHaveBeenCalledTimes(2);
	});

	it("switchNetwork の拒否をそのまま伝播し、再確認を開始しない", async () => {
		const rejection = new Error("User rejected network switch");
		const getCurrentChainId = vi.fn().mockResolvedValueOnce(1n);

		await expect(
			switchNetworkAndWait({
				targetChainId: 84532,
				switchNetwork: vi.fn().mockRejectedValue(rejection),
				getCurrentChainId,
			}),
		).rejects.toBe(rejection);
		expect(getCurrentChainId).toHaveBeenCalledTimes(1);
	});

	it("チェーンが切り替わるまで間隔を空けて再確認する", async () => {
		const getCurrentChainId = vi
			.fn()
			.mockResolvedValueOnce(1n)
			.mockResolvedValueOnce(1n)
			.mockResolvedValueOnce(1n)
			.mockResolvedValueOnce(11155111n);

		await expect(
			switchNetworkAndWait({
				targetChainId: 11155111,
				switchNetwork: vi.fn().mockResolvedValue(undefined),
				getCurrentChainId,
				timeoutMs: 200,
				pollIntervalMs: 5,
			}),
		).resolves.toBe(true);
		expect(getCurrentChainId).toHaveBeenCalledTimes(4);
	});

	it("全体期限を超えたらタイムアウトし、その後のポーリングを停止する", async () => {
		const getCurrentChainId = vi.fn().mockResolvedValue(1n);

		await expect(
			switchNetworkAndWait({
				targetChainId: 11155111,
				switchNetwork: vi.fn().mockResolvedValue(undefined),
				getCurrentChainId,
				timeoutMs: 35,
				pollIntervalMs: 5,
			}),
		).rejects.toBeInstanceOf(WalletNetworkTimeoutError);

		const countAtRejection = getCurrentChainId.mock.calls.length;
		await delay(25);
		expect(getCurrentChainId.mock.calls.length).toBe(countAtRejection);
	});

	it("switchNetwork が応答しなくても期限で停止し、確認を開始しない", async () => {
		let resolveSwitch: (() => void) | undefined;
		const switchNetwork = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					resolveSwitch = resolve;
				}),
		);
		const getCurrentChainId = vi.fn().mockResolvedValueOnce(1n);

		await expect(
			switchNetworkAndWait({
				targetChainId: 11155111,
				switchNetwork,
				getCurrentChainId,
				timeoutMs: 30,
				pollIntervalMs: 5,
			}),
		).rejects.toBeInstanceOf(WalletNetworkTimeoutError);

		resolveSwitch?.();
		await delay(15);
		expect(getCurrentChainId).toHaveBeenCalledTimes(1);
	});

	it("初回確認が応答しなくても期限で停止し、switchNetwork を呼ばない", async () => {
		const switchNetwork = vi.fn();
		let resolveChain: ((chainId: bigint) => void) | undefined;
		const getCurrentChainId = vi.fn(
			() =>
				new Promise<bigint>((resolve) => {
					resolveChain = resolve;
				}),
		);

		await expect(
			switchNetworkAndWait({
				targetChainId: 11155111,
				switchNetwork,
				getCurrentChainId,
				timeoutMs: 30,
				pollIntervalMs: 5,
			}),
		).rejects.toBeInstanceOf(WalletNetworkTimeoutError);

		resolveChain?.(1n);
		await delay(15);
		expect(switchNetwork).not.toHaveBeenCalled();
		expect(getCurrentChainId).toHaveBeenCalledTimes(1);
	});

	it("初回確認中に Abort されたら switchNetwork を呼ばず中断する", async () => {
		const controller = new AbortController();
		const switchNetwork = vi.fn();
		const getCurrentChainId = vi.fn(async () => {
			controller.abort();
			return 1n;
		});

		await expect(
			switchNetworkAndWait({
				targetChainId: 11155111,
				switchNetwork,
				getCurrentChainId,
				signal: controller.signal,
				timeoutMs: 500,
				pollIntervalMs: 5,
			}),
		).rejects.toBeInstanceOf(WalletNetworkAbortError);

		expect(switchNetwork).not.toHaveBeenCalled();
		expect(getCurrentChainId).toHaveBeenCalledTimes(1);
	});

	it("アンマウント相当の Abort で確認ループを停止する", async () => {
		const controller = new AbortController();
		let calls = 0;
		const getCurrentChainId = vi.fn(async () => {
			calls += 1;
			if (calls >= 2) {
				controller.abort();
			}
			return 1n;
		});

		await expect(
			switchNetworkAndWait({
				targetChainId: 11155111,
				switchNetwork: vi.fn().mockResolvedValue(undefined),
				getCurrentChainId,
				signal: controller.signal,
				timeoutMs: 500,
				pollIntervalMs: 5,
			}),
		).rejects.toBeInstanceOf(WalletNetworkAbortError);

		expect(getCurrentChainId).toHaveBeenCalledTimes(2);
	});
});
