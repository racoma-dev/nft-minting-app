export class WalletNetworkTimeoutError extends Error {
	constructor() {
		super("Network switch timed out");
		this.name = "WalletNetworkTimeoutError";
	}
}

export class WalletNetworkAbortError extends Error {
	constructor() {
		super("Network switch aborted");
		this.name = "WalletNetworkAbortError";
	}
}

export interface SwitchNetworkAndWaitOptions {
	targetChainId: number | bigint | string;
	switchNetwork: () => Promise<unknown>;
	getCurrentChainId: () => Promise<number | bigint | string>;
	signal?: AbortSignal;
	timeoutMs?: number;
	pollIntervalMs?: number;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
	if (signal?.aborted) {
		return Promise.reject(new WalletNetworkAbortError());
	}

	return new Promise<void>((resolve, reject) => {
		const onAbort = () => {
			clearTimeout(timer);
			reject(new WalletNetworkAbortError());
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, Math.max(0, ms));
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

function waitWithDeadline<T>(
	promise: Promise<T>,
	signal: AbortSignal | undefined,
	deadline: number,
): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		let settled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;

		const cleanup = () => {
			if (timer) {
				clearTimeout(timer);
				timer = undefined;
			}
			signal?.removeEventListener("abort", onAbort);
		};
		const finish = (callback: () => void) => {
			if (settled) {
				return;
			}
			settled = true;
			cleanup();
			callback();
		};
		const onAbort = () => {
			finish(() => reject(new WalletNetworkAbortError()));
		};

		if (signal?.aborted) {
			finish(() => reject(new WalletNetworkAbortError()));
			return;
		}

		const remaining = deadline - Date.now();
		if (remaining <= 0) {
			finish(() => reject(new WalletNetworkTimeoutError()));
			return;
		}

		timer = setTimeout(() => {
			finish(() => reject(new WalletNetworkTimeoutError()));
		}, remaining);
		signal?.addEventListener("abort", onAbort, { once: true });

		// Always attach handlers so late rejections after timeout/abort are consumed.
		promise.then(
			(value) => finish(() => resolve(value)),
			(error) => finish(() => reject(error)),
		);
	});
}

/**
 * Checks the wallet network inside the same deadline/abort boundary, requests
 * a switch only when needed, and waits until the provider reports the target
 * chain. Returns true when switchNetwork was called.
 */
export async function switchNetworkAndWait({
	targetChainId,
	switchNetwork,
	getCurrentChainId,
	signal,
	timeoutMs = 30000,
	pollIntervalMs = 500,
}: SwitchNetworkAndWaitOptions): Promise<boolean> {
	const target = BigInt(targetChainId);
	const deadline = Date.now() + timeoutMs;

	const assertActive = () => {
		if (signal?.aborted) {
			throw new WalletNetworkAbortError();
		}
		if (Date.now() >= deadline) {
			throw new WalletNetworkTimeoutError();
		}
	};
	const readChainId = () =>
		waitWithDeadline(
			Promise.resolve().then(() => getCurrentChainId()),
			signal,
			deadline,
		);

	assertActive();
	const initialChainId = await readChainId();
	if (BigInt(initialChainId) === target) {
		return false;
	}

	assertActive();
	await waitWithDeadline(
		Promise.resolve().then(() => switchNetwork()),
		signal,
		deadline,
	);

	for (;;) {
		assertActive();
		const currentChainId = await readChainId();
		if (BigInt(currentChainId) === target) {
			return true;
		}

		assertActive();
		const remaining = deadline - Date.now();
		if (remaining <= 0) {
			throw new WalletNetworkTimeoutError();
		}
		await abortableSleep(Math.min(pollIntervalMs, remaining), signal);
	}
}
