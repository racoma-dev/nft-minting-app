import { ethers } from "ethers";
import {
	GASLESS_CHAIN_UNKNOWN_BROADCAST_MAX_TTL_MS,
	GASLESS_CHAIN_UNKNOWN_BROADCAST_TTL_MS,
	GASLESS_MAX_CHAIN_BROADCAST_BLOCKS,
	GASLESS_MAX_TRACKED_PENDING_SENDS,
	GASLESS_PENDING_SEND_MAX_TTL_MS,
	GASLESS_PENDING_SEND_TTL_MS,
	GASLESS_PREFLIGHT_TIMEOUT_MS,
	GASLESS_SEND_TIMEOUT_MS,
	GASLESS_SIGNATURE_VALIDITY_SECONDS,
	GASLESS_TOTAL_DEADLINE_MS,
	GASLESS_TX_WAIT_TIMEOUT_MS,
	type GaslessNetworkConfig,
	getGaslessNetwork,
} from "./gasless-config";
import { GaslessApiError, gaslessErrors, isGaslessApiError } from "./gasless-errors";
import {
	validateMintParamsInput,
	validateMintRequestInput,
} from "./gasless-validation";
import { getRelayerWallet } from "./relayer-wallet";

const MESSAGE_TYPES = [
	"address",
	"address",
	"uint256",
	"uint256",
	"uint256",
	"address",
] as const;

const TRANSACTION_HASH_PATTERN = /^0x[0-9a-fA-F]{64}$/;

const DEFINITE_BROADCAST_REJECTION_CODES = [
	"INSUFFICIENT_FUNDS",
	"NONCE_EXPIRED",
	"REPLACEMENT_UNDERPRICED",
	"UNSUPPORTED_OPERATION",
	"INVALID_ARGUMENT",
	"ACTION_REJECTED",
	"CALL_EXCEPTION",
] as const;

type GaslessMintContract = {
	getNonce(address: string): Promise<bigint>;
	paused(): Promise<boolean>;
	isRelayer(address: string): Promise<boolean>;
	remainingTotalSupply(): Promise<bigint>;
	remainingMintAmount(address: string): Promise<bigint>;
	gaslessMint: {
		populateTransaction(
			address: string,
			quantity: number,
			nonce: bigint,
			expiry: number,
			signature: string,
		): Promise<ethers.TransactionRequest>;
		staticCall(
			address: string,
			quantity: number,
			nonce: bigint,
			expiry: number,
			signature: string,
		): Promise<unknown>;
	};
};

type TrackedPendingSend = {
	transactionHash: string;
	expiresAt: number;
};

const chainSubmissionLocks = new Set<string>();
const trackedPendingSends = new Map<string, TrackedPendingSend>();
const chainUnknownBroadcastBlocks = new Map<string, number>();

function pendingSendKey(
	chainId: string,
	signer: string,
	nonce: string,
): string {
	return `${chainId}:${signer.toLowerCase()}:${nonce}`;
}

function pruneTrackedPendingSends(now: number): void {
	for (const [key, entry] of trackedPendingSends) {
		if (entry.expiresAt <= now) {
			trackedPendingSends.delete(key);
		}
	}
}

function getTrackedPendingSend(key: string): TrackedPendingSend | undefined {
	const now = Date.now();
	pruneTrackedPendingSends(now);
	const entry = trackedPendingSends.get(key);
	if (entry && entry.expiresAt <= now) {
		trackedPendingSends.delete(key);
		return undefined;
	}
	return entry;
}

function trackPendingSend(
	key: string,
	transactionHash: string,
	ttlMs: number,
): void {
	const now = Date.now();
	pruneTrackedPendingSends(now);
	const boundedTtl = Math.min(
		Math.max(0, ttlMs),
		GASLESS_PENDING_SEND_MAX_TTL_MS,
	);

	while (trackedPendingSends.size >= GASLESS_MAX_TRACKED_PENDING_SENDS) {
		const oldestKey = trackedPendingSends.keys().next().value;
		if (oldestKey === undefined) {
			break;
		}
		trackedPendingSends.delete(oldestKey);
	}

	trackedPendingSends.set(key, {
		transactionHash,
		expiresAt: now + boundedTtl,
	});
}

function clearTrackedPendingSend(key: string): void {
	trackedPendingSends.delete(key);
}

function pruneChainUnknownBroadcastBlocks(now: number): void {
	for (const [chainId, expiresAt] of chainUnknownBroadcastBlocks) {
		if (expiresAt <= now) {
			chainUnknownBroadcastBlocks.delete(chainId);
		}
	}
}

function isChainUnknownBroadcastBlocked(chainId: string): boolean {
	const now = Date.now();
	pruneChainUnknownBroadcastBlocks(now);
	const expiresAt = chainUnknownBroadcastBlocks.get(chainId);
	if (expiresAt === undefined) {
		return false;
	}
	if (expiresAt <= now) {
		chainUnknownBroadcastBlocks.delete(chainId);
		return false;
	}
	return true;
}

function blockChainAfterUnknownBroadcast(chainId: string, ttlMs: number): void {
	const now = Date.now();
	pruneChainUnknownBroadcastBlocks(now);
	const boundedTtl = Math.min(
		Math.max(0, ttlMs),
		GASLESS_CHAIN_UNKNOWN_BROADCAST_MAX_TTL_MS,
	);

	while (
		chainUnknownBroadcastBlocks.size >= GASLESS_MAX_CHAIN_BROADCAST_BLOCKS
	) {
		const oldestChainId = chainUnknownBroadcastBlocks.keys().next().value;
		if (oldestChainId === undefined) {
			break;
		}
		chainUnknownBroadcastBlocks.delete(oldestChainId);
	}

	chainUnknownBroadcastBlocks.set(chainId, now + boundedTtl);
}

function acquireChainLock(chainId: string): () => void {
	if (chainSubmissionLocks.has(chainId)) {
		throw gaslessErrors.conflict();
	}

	chainSubmissionLocks.add(chainId);
	let released = false;
	return () => {
		if (!released) {
			released = true;
			chainSubmissionLocks.delete(chainId);
		}
	};
}

function createProvider(rpcUrl: string): ethers.JsonRpcProvider {
	try {
		return new ethers.JsonRpcProvider(rpcUrl);
	} catch {
		throw gaslessErrors.relayerUnavailable();
	}
}

function createGaslessContract(
	network: GaslessNetworkConfig,
	runner: ethers.ContractRunner,
): GaslessMintContract {
	return new ethers.Contract(
		network.contractAddress,
		network.abi,
		runner,
	) as unknown as GaslessMintContract;
}

async function withTimeout<T>(
	promise: Promise<T>,
	timeoutMs: number,
	timeoutError: GaslessApiError,
): Promise<T> {
	if (timeoutMs <= 0) {
		promise.catch(() => undefined);
		throw timeoutError;
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeoutPromise = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(timeoutError), timeoutMs);
	});

	try {
		return await Promise.race([promise, timeoutPromise]);
	} finally {
		if (timer !== undefined) {
			clearTimeout(timer);
		}
	}
}

function buildMessageHash(
	relayerAddress: string,
	input: {
		address: string;
		quantity: number;
		nonce: bigint;
		expiry: number;
	},
	network: GaslessNetworkConfig,
): string {
	try {
		return ethers.solidityPackedKeccak256(MESSAGE_TYPES, [
			relayerAddress,
			input.address,
			input.quantity,
			input.nonce,
			input.expiry,
			network.contractAddress,
		]);
	} catch {
		throw gaslessErrors.relayerUnavailable();
	}
}

function readUint256(value: unknown): bigint {
	try {
		return BigInt(value as bigint | string | number);
	} catch {
		throw gaslessErrors.relayerUnavailable();
	}
}

function isDefiniteBroadcastRejection(error: unknown): boolean {
	if (isGaslessApiError(error)) {
		return false;
	}

	for (const code of DEFINITE_BROADCAST_REJECTION_CODES) {
		if (ethers.isError(error, code)) {
			return true;
		}
	}

	return false;
}

export function isSupportedNetwork(networkId: string): boolean {
	return getGaslessNetwork(networkId) !== undefined;
}

export const getMintParams = async (
	signer: string,
	quantity: number,
	networkId: string,
) => {
	const input = validateMintParamsInput(signer, quantity, networkId);
	const network = getGaslessNetwork(input.chainId);
	if (!network) {
		throw gaslessErrors.unsupportedNetwork();
	}

	const relayerWallet = getRelayerWallet();
	const relayerAddress = relayerWallet.address;
	const provider = createProvider(network.rpcUrl);

	try {
		const contract = createGaslessContract(network, provider);
		const nonceRaw = await withTimeout(
			Promise.resolve().then(() => contract.getNonce(input.address)),
			GASLESS_PREFLIGHT_TIMEOUT_MS,
			gaslessErrors.relayerTimeout(),
		);
		const nonce = readUint256(nonceRaw);

		if (
			getTrackedPendingSend(
				pendingSendKey(input.chainId, input.address, nonce.toString()),
			)
		) {
			throw gaslessErrors.conflict();
		}

		const expiry =
			Math.floor(Date.now() / 1000) + GASLESS_SIGNATURE_VALIDITY_SECONDS;

		const messageHash = buildMessageHash(
			relayerAddress,
			{
				address: input.address,
				quantity: input.quantity,
				nonce,
				expiry,
			},
			network,
		);

		return {
			nonce: nonce.toString(),
			expiry,
			messageToSign: ethers.hexlify(messageHash),
		};
	} catch (error) {
		if (isGaslessApiError(error)) {
			throw error;
		}
		throw gaslessErrors.relayerUnavailable();
	} finally {
		provider.destroy();
	}
};

export type VerifyAndMintOptions = {
	waitTimeoutMs?: number;
	sendTimeoutMs?: number;
	pendingTtlMs?: number;
	chainBlockTtlMs?: number;
	totalTimeoutMs?: number;
};

export type VerifyAndMintResult =
	| {
			transactionHash: string;
			blockNumber: string;
	  }
	| {
			status: "pending";
			transactionHash: string;
	  };

export const verifyAndMint = async (
	address: string,
	quantity: number,
	nonce: string,
	expiry: number,
	signature: string,
	networkId: string,
	options: VerifyAndMintOptions = {},
): Promise<VerifyAndMintResult> => {
	const totalTimeoutMs = Math.min(
		Math.max(0, options.totalTimeoutMs ?? GASLESS_TOTAL_DEADLINE_MS),
		GASLESS_TOTAL_DEADLINE_MS,
	);
	const deadline = Date.now() + totalTimeoutMs;

	const input = validateMintRequestInput(
		address,
		quantity,
		nonce,
		expiry,
		signature,
		networkId,
	);
	const network = getGaslessNetwork(input.chainId);
	if (!network) {
		throw gaslessErrors.unsupportedNetwork();
	}

	const relayerWallet = getRelayerWallet();
	const relayerAddress = relayerWallet.address;
	if (typeof relayerAddress !== "string" || relayerAddress.length === 0) {
		throw gaslessErrors.relayerConfig();
	}

	const nonceValue = BigInt(input.nonce);
	const messageHash = buildMessageHash(
		relayerAddress,
		{
			address: input.address,
			quantity: input.quantity,
			nonce: nonceValue,
			expiry: input.expiry,
		},
		network,
	);

	let recoveredAddress: string;
	try {
		recoveredAddress = ethers.verifyMessage(
			ethers.getBytes(messageHash),
			input.signature,
		);
	} catch {
		throw gaslessErrors.invalidSignature();
	}

	if (
		typeof recoveredAddress !== "string" ||
		recoveredAddress.toLowerCase() !== input.address.toLowerCase()
	) {
		throw gaslessErrors.invalidSignature();
	}

	const pendingKey = pendingSendKey(input.chainId, input.address, input.nonce);
	if (getTrackedPendingSend(pendingKey)) {
		throw gaslessErrors.conflict();
	}
	if (isChainUnknownBroadcastBlocked(input.chainId)) {
		throw gaslessErrors.conflict();
	}

	const releaseChainLock = acquireChainLock(input.chainId);
	let provider: ethers.JsonRpcProvider | undefined;

	try {
		const activeProvider = createProvider(network.rpcUrl);
		provider = activeProvider;
		const connectedRelayerWallet = relayerWallet.connect(activeProvider);
		const contract = createGaslessContract(network, connectedRelayerWallet);

		const sendTimeoutMs = options.sendTimeoutMs ?? GASLESS_SEND_TIMEOUT_MS;
		const pendingTtlMs = Math.min(
			Math.max(0, options.pendingTtlMs ?? GASLESS_PENDING_SEND_TTL_MS),
			GASLESS_PENDING_SEND_MAX_TTL_MS,
		);
		const chainBlockTtlMs = Math.min(
			Math.max(
				0,
				options.chainBlockTtlMs ?? GASLESS_CHAIN_UNKNOWN_BROADCAST_TTL_MS,
			),
			GASLESS_CHAIN_UNKNOWN_BROADCAST_MAX_TTL_MS,
		);

		const preflightBudgetMs = Math.min(
			GASLESS_PREFLIGHT_TIMEOUT_MS,
			deadline - Date.now(),
		);
		if (preflightBudgetMs <= 0) {
			throw gaslessErrors.relayerTimeout();
		}

		const preflight = Promise.resolve().then(async () => {
			const providerNetwork = await activeProvider.getNetwork();
			if (providerNetwork.chainId !== BigInt(input.chainId)) {
				throw gaslessErrors.relayerUnavailable();
			}

			const latestBlock = await activeProvider.getBlock("latest");
			const latestTimestamp = latestBlock?.timestamp;
			if (
				typeof latestTimestamp !== "number" ||
				latestTimestamp > input.expiry ||
				Math.floor(Date.now() / 1000) > input.expiry
			) {
				throw gaslessErrors.expired();
			}

			const [
				paused,
				onChainNonceRaw,
				relayerAuthorized,
				remainingTotalRaw,
				remainingForSignerRaw,
			] = await Promise.all([
				contract.paused(),
				contract.getNonce(input.address),
				contract.isRelayer(relayerAddress),
				contract.remainingTotalSupply(),
				contract.remainingMintAmount(input.address),
			]);

			if (paused === true) {
				throw gaslessErrors.unavailable();
			}
			if (relayerAuthorized !== true) {
				throw gaslessErrors.relayerUnauthorized();
			}

			const onChainNonce = readUint256(onChainNonceRaw);
			if (onChainNonce !== nonceValue) {
				throw gaslessErrors.conflict();
			}

			const quantityValue = BigInt(input.quantity);
			if (
				readUint256(remainingTotalRaw) < quantityValue ||
				readUint256(remainingForSignerRaw) < quantityValue
			) {
				throw gaslessErrors.unavailable();
			}

			try {
				await contract.gaslessMint.staticCall(
					input.address,
					input.quantity,
					nonceValue,
					input.expiry,
					input.signature,
				);
			} catch {
				throw gaslessErrors.simulationFailed();
			}
		});

		await withTimeout(
			preflight,
			preflightBudgetMs,
			gaslessErrors.relayerTimeout(),
		);

		const populateBudgetMs = Math.min(
			sendTimeoutMs,
			deadline - Date.now(),
		);
		if (populateBudgetMs <= 0) {
			throw gaslessErrors.relayerTimeout();
		}

		let populatedTransaction: ethers.TransactionRequest;
		try {
			populatedTransaction = await withTimeout(
				Promise.resolve().then(async () => {
					const contractTransaction =
						await contract.gaslessMint.populateTransaction(
							input.address,
							input.quantity,
							nonceValue,
							input.expiry,
							input.signature,
						);
					return await connectedRelayerWallet.populateTransaction(
						contractTransaction,
					);
				}),
				populateBudgetMs,
				gaslessErrors.relayerTimeout(),
			);
		} catch (error) {
			if (isGaslessApiError(error)) {
				throw error;
			}
			throw gaslessErrors.transactionFailed();
		}

		let signedTransaction: string;
		try {
			const signed = await connectedRelayerWallet.signTransaction(
				populatedTransaction,
			);
			if (typeof signed !== "string" || signed.length === 0) {
				throw new Error("Invalid signed transaction");
			}
			signedTransaction = signed;
		} catch {
			throw gaslessErrors.transactionFailed();
		}

		let transactionHash: string;
		try {
			const computedHash = ethers.keccak256(signedTransaction);
			if (
				typeof computedHash !== "string" ||
				!TRANSACTION_HASH_PATTERN.test(computedHash)
			) {
				throw new Error("Invalid transaction hash");
			}
			transactionHash = computedHash;
		} catch {
			throw gaslessErrors.transactionFailed();
		}

		const broadcastBudgetMs = Math.min(
			sendTimeoutMs,
			deadline - Date.now(),
		);
		if (broadcastBudgetMs <= 0) {
			throw gaslessErrors.relayerTimeout();
		}

		let broadcastTransaction: ethers.TransactionResponse;
		try {
			broadcastTransaction = await withTimeout(
				Promise.resolve().then(() =>
					activeProvider.broadcastTransaction(signedTransaction),
				),
				broadcastBudgetMs,
				gaslessErrors.relayerTimeout(),
			);
		} catch (error) {
			if (isDefiniteBroadcastRejection(error)) {
				throw gaslessErrors.transactionFailed();
			}
			trackPendingSend(pendingKey, transactionHash, pendingTtlMs);
			blockChainAfterUnknownBroadcast(input.chainId, chainBlockTtlMs);
			return { status: "pending", transactionHash };
		}

		const waitTimeoutMs =
			options.waitTimeoutMs ?? GASLESS_TX_WAIT_TIMEOUT_MS;
		const waitBudgetMs = Math.min(waitTimeoutMs, deadline - Date.now());
		if (waitBudgetMs <= 0) {
			trackPendingSend(pendingKey, transactionHash, pendingTtlMs);
			return { status: "pending", transactionHash };
		}

		try {
			const receipt = await withTimeout(
				Promise.resolve().then(() =>
					broadcastTransaction.wait(1, waitBudgetMs),
				),
				waitBudgetMs,
				gaslessErrors.relayerTimeout(),
			);
			if (!receipt) {
				trackPendingSend(pendingKey, transactionHash, pendingTtlMs);
				return { status: "pending", transactionHash };
			}

			const receiptHash =
				typeof receipt.hash === "string" && receipt.hash.length > 0
					? receipt.hash
					: transactionHash;
			if (
				typeof receipt.blockNumber !== "number" ||
				!Number.isInteger(receipt.blockNumber) ||
				receipt.blockNumber < 0
			) {
				trackPendingSend(pendingKey, transactionHash, pendingTtlMs);
				return { status: "pending", transactionHash };
			}

			clearTrackedPendingSend(pendingKey);
			return {
				transactionHash: receiptHash,
				blockNumber: String(receipt.blockNumber),
			};
		} catch (error) {
			if (ethers.isError(error, "CALL_EXCEPTION")) {
				throw gaslessErrors.transactionFailed();
			}
			trackPendingSend(pendingKey, transactionHash, pendingTtlMs);
			return { status: "pending", transactionHash };
		}
	} catch (error) {
		if (isGaslessApiError(error)) {
			throw error;
		}
		throw gaslessErrors.relayerUnavailable();
	} finally {
		releaseChainLock();
		provider?.destroy();
	}
};
