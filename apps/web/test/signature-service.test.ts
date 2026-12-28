import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gaslessERC721AbiMap } from "@/config/abi-map";
import { networkConfig } from "@/config/network-config";
import { getGaslessNetwork } from "@/lib/server/gasless-config";

const mocks = vi.hoisted(() => ({
	provider: {
		getNetwork: vi.fn(),
		getBlock: vi.fn(),
		broadcastTransaction: vi.fn(),
		destroy: vi.fn(),
	},
	contract: {
		getNonce: vi.fn(),
		paused: vi.fn(),
		isRelayer: vi.fn(),
		remainingTotalSupply: vi.fn(),
		remainingMintAmount: vi.fn(),
		gaslessMint: {
			populateTransaction: vi.fn(),
			staticCall: vi.fn(),
		},
	},
	wallet: {
		address: "",
		connect: vi.fn(),
	},
	connectedWallet: {
		address: "",
		populateTransaction: vi.fn(),
		signTransaction: vi.fn(),
	},
	JsonRpcProvider: vi.fn(),
	Contract: vi.fn(),
	Wallet: vi.fn(),
	solidityPackedKeccak256: vi.fn(),
	keccak256: vi.fn(),
	hexlify: vi.fn(),
	getBytes: vi.fn(),
	verifyMessage: vi.fn(),
	isAddress: vi.fn(),
	isError: vi.fn(),
}));

vi.mock("ethers", () => ({
	ethers: {
		JsonRpcProvider: mocks.JsonRpcProvider,
		Contract: mocks.Contract,
		Wallet: mocks.Wallet,
		solidityPackedKeccak256: mocks.solidityPackedKeccak256,
		keccak256: mocks.keccak256,
		hexlify: mocks.hexlify,
		getBytes: mocks.getBytes,
		verifyMessage: mocks.verifyMessage,
		isAddress: mocks.isAddress,
		isError: mocks.isError,
	},
}));

const ADDRESS = "0x1111111111111111111111111111111111111111";
const RELAYER_ADDRESS = "0x2222222222222222222222222222222222222222";
const OTHER_ADDRESS = "0x3333333333333333333333333333333333333333";
const VALID_SIGNATURE = `0x${"ab".repeat(65)}`;
const OTHER_SIGNATURE = `0x${"cd".repeat(65)}`;
const NOW_SECONDS = 1777680000;
const VALID_EXPIRY = NOW_SECONDS + 3600;
const CHAIN_ID = "11155111";
const SIGNED_TRANSACTION = "0xdummysignedtransaction";
const TX_HASH = `0x${"ab".repeat(32)}`;
const TX_HASH_2 = `0x${"cd".repeat(32)}`;

function deferred<T>() {
	let resolve!: (value: T | PromiseLike<T>) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function currentTestFlags() {
	// Ensure tests exercise the shared config module against the actual config files.
	const sepolia = networkConfig.find(
		(network) => network.networkId === CHAIN_ID,
	);
	expect(sepolia).toBeDefined();
	if (!sepolia) {
		throw new Error("Sepolia config missing");
	}
	expect(getGaslessNetwork(CHAIN_ID)).toMatchObject({
		chainId: CHAIN_ID,
		rpcUrl: sepolia.rpcUrl,
		contractAddress: sepolia.gaslessMintCollectionAddress,
	});
	expect(getGaslessNetwork(CHAIN_ID)?.abi).toEqual(
		gaslessERC721AbiMap[CHAIN_ID].abi,
	);
}

describe("signature-service", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.resetAllMocks();
		vi.setSystemTime(new Date("2026-05-02T00:00:00.000Z"));
		process.env.RELAYER_PRIVATE_KEY = "0xdummy-relayer-private-key";

		mocks.provider.getNetwork.mockResolvedValue({ chainId: 11155111n });
		mocks.provider.getBlock.mockResolvedValue({ timestamp: NOW_SECONDS });
		mocks.provider.broadcastTransaction.mockResolvedValue({
			hash: TX_HASH,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH,
				blockNumber: 12345,
			}),
		});
		mocks.provider.destroy.mockReturnValue(undefined);
		mocks.JsonRpcProvider.mockImplementation(function () {
			return mocks.provider;
		});

		mocks.contract.getNonce.mockResolvedValue(42n);
		mocks.contract.paused.mockResolvedValue(false);
		mocks.contract.isRelayer.mockResolvedValue(true);
		mocks.contract.remainingTotalSupply.mockResolvedValue(100n);
		mocks.contract.remainingMintAmount.mockResolvedValue(10n);
		mocks.contract.gaslessMint.staticCall.mockResolvedValue(undefined);
		mocks.contract.gaslessMint.populateTransaction.mockResolvedValue({
			to: "0x4444444444444444444444444444444444444444",
			data: "0xpopulated",
		});
		mocks.Contract.mockImplementation(function () {
			return mocks.contract;
		});

		mocks.wallet.address = RELAYER_ADDRESS;
		mocks.wallet.connect.mockReturnValue(mocks.connectedWallet);
		mocks.connectedWallet.address = RELAYER_ADDRESS;
		mocks.connectedWallet.populateTransaction.mockImplementation(
			async (transaction: Record<string, unknown>) => ({
				...transaction,
				from: RELAYER_ADDRESS,
				chainId: 11155111n,
				nonce: 7,
				gasLimit: 21000n,
				maxFeePerGas: 1n,
				maxPriorityFeePerGas: 1n,
				type: 2,
			}),
		);
		mocks.connectedWallet.signTransaction.mockResolvedValue(SIGNED_TRANSACTION);
		mocks.Wallet.mockImplementation(function () {
			return mocks.wallet;
		});

		mocks.solidityPackedKeccak256.mockReturnValue("0xmessagehash");
		mocks.keccak256.mockReturnValue(TX_HASH);
		mocks.hexlify.mockImplementation((value: string) => value);
		mocks.getBytes.mockImplementation((value: string) => `bytes:${value}`);
		mocks.verifyMessage.mockReturnValue(ADDRESS);
		mocks.isAddress.mockImplementation(
			(value: string) =>
				typeof value === "string" && /^0x[a-fA-F0-9]{40}$/.test(value),
		);
		mocks.isError.mockImplementation(
			(error: unknown, code: string) =>
				Boolean(
					error &&
						typeof error === "object" &&
						"code" in error &&
						(error as { code?: unknown }).code === code,
				),
		);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("共有設定からサポート6チェーンを解決し、引退・未配備・危険なキーを除外する", async () => {
		currentTestFlags();
		const { isSupportedNetwork } = await import(
			"@/lib/server/signature-service"
		);

		const expectedChains = [
			"11155111",
			"80002",
			"11155420",
			"421614",
			"84532",
			"59141",
		];
		for (const chainId of expectedChains) {
			expect(isSupportedNetwork(chainId)).toBe(true);
		}

		for (const unsupported of [
			"168587773",
			"97",
			"999",
			"__proto__",
			"constructor",
			"toString",
		]) {
			expect(isSupportedNetwork(unsupported)).toBe(false);
			expect(getGaslessNetwork(unsupported)).toBeUndefined();
		}
	});

	it("サポート対象ネットワークのmintパラメータを生成する", async () => {
		const { getMintParams } = await import("@/lib/server/signature-service");

		const result = await getMintParams(ADDRESS, 2, CHAIN_ID);

		expect(result).toEqual({
			nonce: "42",
			expiry: VALID_EXPIRY,
			messageToSign: "0xmessagehash",
		});
		expect(mocks.JsonRpcProvider).toHaveBeenCalledWith(
			networkConfig.find((network) => network.networkId === CHAIN_ID)?.rpcUrl,
		);
		expect(mocks.Contract).toHaveBeenCalledWith(
			networkConfig.find((network) => network.networkId === CHAIN_ID)
				?.gaslessMintCollectionAddress,
			gaslessERC721AbiMap[CHAIN_ID].abi,
			mocks.provider,
		);
		expect(mocks.contract.getNonce).toHaveBeenCalledWith(ADDRESS);
		expect(mocks.solidityPackedKeccak256).toHaveBeenCalledWith(
			["address", "address", "uint256", "uint256", "uint256", "address"],
			[
				RELAYER_ADDRESS,
				ADDRESS,
				2,
				42n,
				VALID_EXPIRY,
				networkConfig.find((network) => network.networkId === CHAIN_ID)
					?.gaslessMintCollectionAddress,
			],
		);
		expect(mocks.provider.destroy).toHaveBeenCalled();
	});

	it("未対応・引退・未配備ネットワークではmintパラメータを生成しない", async () => {
		const { getMintParams } = await import("@/lib/server/signature-service");

		for (const chainId of ["999", "168587773", "97", "__proto__"]) {
			await expect(getMintParams(ADDRESS, 1, chainId)).rejects.toMatchObject({
				status: 400,
			});
		}
		expect(mocks.Contract).not.toHaveBeenCalled();
	});

	it("不正な入力ではmintパラメータを生成しない", async () => {
		const { getMintParams } = await import("@/lib/server/signature-service");

		for (const [signer, quantity] of [
			["not-an-address", 1],
			[ADDRESS, 0],
			[ADDRESS, 1.5],
			[ADDRESS, Number.MAX_SAFE_INTEGER + 1],
		] as const) {
			await expect(
				getMintParams(signer, quantity, CHAIN_ID),
			).rejects.toMatchObject({ status: 400 });
		}
		expect(mocks.Contract).not.toHaveBeenCalled();
	});

	it("relayer秘密鍵が未設定なら実値を外部に出さず503固定エラーにする", async () => {
		delete process.env.RELAYER_PRIVATE_KEY;
		const { getMintParams } = await import("@/lib/server/signature-service");

		await expect(getMintParams(ADDRESS, 1, CHAIN_ID)).rejects.toMatchObject({
			status: 503,
			message: "Relayer is not configured",
		});
		expect(mocks.Wallet).not.toHaveBeenCalled();
		expect(mocks.Contract).not.toHaveBeenCalled();
	});

	it("relayer秘密鍵が不正でも詳細を返さず503固定エラーにする", async () => {
		mocks.Wallet.mockImplementation(function () {
			throw new Error("invalid private key 0xsecret-material");
		});
		const { getMintParams } = await import("@/lib/server/signature-service");

		let caught: unknown;
		try {
			await getMintParams(ADDRESS, 1, CHAIN_ID);
		} catch (error) {
			caught = error;
		}

		expect(caught).toMatchObject({
			status: 503,
			message: "Relayer is not configured",
		});
		expect(JSON.stringify(caught)).not.toContain("secret-material");
		expect(mocks.Contract).not.toHaveBeenCalled();
	});

	it("relayer秘密鍵のtrim判定とWallet生成引数を一致させる", async () => {
		process.env.RELAYER_PRIVATE_KEY = "  dummy-trimmed-key  ";
		const { getMintParams } = await import("@/lib/server/signature-service");

		await getMintParams(ADDRESS, 1, CHAIN_ID);
		expect(mocks.Wallet).toHaveBeenCalledWith("dummy-trimmed-key");

		mocks.Wallet.mockClear();
		process.env.RELAYER_PRIVATE_KEY = "   ";
		await expect(getMintParams(ADDRESS, 1, CHAIN_ID)).rejects.toMatchObject({
			status: 503,
			message: "Relayer is not configured",
		});
		expect(mocks.Wallet).not.toHaveBeenCalled();
	});

	it("署名者と復元アドレスが一致すれば事前確認・署名・ハッシュ確定後に送信する", async () => {
		const wait = vi.fn().mockResolvedValue({
			hash: TX_HASH,
			blockNumber: 12345,
		});
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait,
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		const result = await verifyAndMint(
			ADDRESS,
			1,
			"42",
			VALID_EXPIRY,
			VALID_SIGNATURE,
			CHAIN_ID,
		);

		expect(result).toEqual({
			transactionHash: TX_HASH,
			blockNumber: "12345",
		});
		expect(mocks.provider.getNetwork).toHaveBeenCalled();
		expect(mocks.provider.getBlock).toHaveBeenCalledWith("latest");
		expect(mocks.contract.paused).toHaveBeenCalled();
		expect(mocks.contract.getNonce).toHaveBeenCalledWith(ADDRESS);
		expect(mocks.contract.isRelayer).toHaveBeenCalledWith(RELAYER_ADDRESS);
		expect(mocks.contract.remainingTotalSupply).toHaveBeenCalled();
		expect(mocks.contract.remainingMintAmount).toHaveBeenCalledWith(ADDRESS);
		expect(mocks.contract.gaslessMint.staticCall).toHaveBeenCalledWith(
			ADDRESS,
			1,
			42n,
			VALID_EXPIRY,
			VALID_SIGNATURE,
		);
		expect(mocks.contract.gaslessMint.populateTransaction).toHaveBeenCalledWith(
			ADDRESS,
			1,
			42n,
			VALID_EXPIRY,
			VALID_SIGNATURE,
		);
		expect(mocks.connectedWallet.populateTransaction).toHaveBeenCalledWith({
			to: "0x4444444444444444444444444444444444444444",
			data: "0xpopulated",
		});
		expect(mocks.connectedWallet.signTransaction).toHaveBeenCalledWith({
			to: "0x4444444444444444444444444444444444444444",
			data: "0xpopulated",
			from: RELAYER_ADDRESS,
			chainId: 11155111n,
			nonce: 7,
			gasLimit: 21000n,
			maxFeePerGas: 1n,
			maxPriorityFeePerGas: 1n,
			type: 2,
		});
		expect(mocks.keccak256).toHaveBeenCalledWith(SIGNED_TRANSACTION);
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledWith(
			SIGNED_TRANSACTION,
		);
		expect(wait).toHaveBeenCalledWith(1, 12000);
		expect(mocks.provider.destroy).toHaveBeenCalled();
	});

	it("署名者と復元アドレスが一致しなければ送信しない", async () => {
		mocks.verifyMessage.mockReturnValue(OTHER_ADDRESS);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 400, message: "Invalid signature" });
		expect(mocks.Contract).not.toHaveBeenCalled();
		expect(mocks.contract.gaslessMint.populateTransaction).not.toHaveBeenCalled();
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("署名形式が不正なら検証処理や送信を実行しない", async () => {
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		for (const signature of ["0x", "0x1234", "not-hex", `0x${"zz".repeat(65)}`]) {
			await expect(
				verifyAndMint(
					ADDRESS,
					1,
					"42",
					VALID_EXPIRY,
					signature,
					CHAIN_ID,
				),
			).rejects.toMatchObject({ status: 400, message: "Invalid signature" });
		}
		expect(mocks.verifyMessage).not.toHaveBeenCalled();
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("期限切れの署名リクエストは送信しない", async () => {
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				NOW_SECONDS,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 400, message: "Mint request expired" });
		expect(mocks.Contract).not.toHaveBeenCalled();
	});

	it("最新ブロック時刻が期限を過ぎていれば送信しない", async () => {
		mocks.provider.getBlock.mockResolvedValue({
			timestamp: VALID_EXPIRY + 1,
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 400, message: "Mint request expired" });
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("RPCのchainIdがリクエストと一致しなければ送信しない", async () => {
		mocks.provider.getNetwork.mockResolvedValue({ chainId: 1n });
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 502 });
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("オンチェーンnonceが一致しなければ送信しない", async () => {
		mocks.contract.getNonce.mockResolvedValue(43n);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 409, message: "Mint request conflict" });
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("一時停止・残数不足・mint上限・relayer権限なし・シミュレーション失敗では送信しない", async () => {
		const { verifyAndMint } = await import("@/lib/server/signature-service");
		const cases: Array<{ setup: () => void; status: number }> = [
			{
				setup: () => mocks.contract.paused.mockResolvedValue(true),
				status: 400,
			},
			{
				setup: () => mocks.contract.remainingTotalSupply.mockResolvedValue(0n),
				status: 400,
			},
			{
				setup: () => mocks.contract.remainingMintAmount.mockResolvedValue(0n),
				status: 400,
			},
			{
				setup: () => mocks.contract.isRelayer.mockResolvedValue(false),
				status: 503,
			},
			{
				setup: () =>
					mocks.contract.gaslessMint.staticCall.mockRejectedValue(
						new Error("execution reverted: secret details"),
					),
				status: 400,
			},
		];

		for (const testCase of cases) {
			mocks.contract.paused.mockResolvedValue(false);
			mocks.contract.remainingTotalSupply.mockResolvedValue(100n);
			mocks.contract.remainingMintAmount.mockResolvedValue(10n);
			mocks.contract.isRelayer.mockResolvedValue(true);
			mocks.contract.gaslessMint.staticCall.mockResolvedValue(undefined);
			testCase.setup();

			let caught: unknown;
			try {
				await verifyAndMint(
					ADDRESS,
					1,
					"42",
					VALID_EXPIRY,
					VALID_SIGNATURE,
					CHAIN_ID,
				);
			} catch (error) {
				caught = error;
			}
			expect(caught).toMatchObject({ status: testCase.status });
			expect(JSON.stringify(caught)).not.toContain("secret details");
		}
		expect(mocks.contract.gaslessMint.populateTransaction).not.toHaveBeenCalled();
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("populateTransactionの失敗やタイムアウトは送信前の失敗として固定エラーにする", async () => {
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		mocks.contract.gaslessMint.populateTransaction.mockRejectedValueOnce(
			new Error("estimate failed secret"),
		);
		let caught: unknown;
		try {
			await verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toMatchObject({
			status: 502,
			message: "Mint transaction failed",
		});
		expect(JSON.stringify(caught)).not.toContain("secret");
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();

		mocks.connectedWallet.populateTransaction.mockImplementationOnce(
			() => new Promise(() => undefined),
		);
		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
				{ totalTimeoutMs: 20, sendTimeoutMs: 8000 },
			),
		).rejects.toMatchObject({
			status: 504,
			message: "Relayer service timeout",
		});
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("署名処理の失敗は詳細を漏らさず送信しない", async () => {
		mocks.connectedWallet.signTransaction.mockRejectedValueOnce(
			new Error("signing failed with dummy-secret"),
		);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		let caught: unknown;
		try {
			await verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			);
		} catch (error) {
			caught = error;
		}

		expect(caught).toMatchObject({
			status: 502,
			message: "Mint transaction failed",
		});
		expect(JSON.stringify(caught)).not.toContain("dummy-secret");
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("同じチェーンの送信競合を単一インスタンス内で拒否し、完了後に解放する", async () => {
		const waitStarted = deferred<void>();
		const receipt = deferred<{ hash: string; blockNumber: number }>();
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait: () => {
				waitStarted.resolve();
				return receipt.promise;
			},
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		const first = verifyAndMint(
			ADDRESS,
			1,
			"42",
			VALID_EXPIRY,
			VALID_SIGNATURE,
			CHAIN_ID,
		);
		await waitStarted.promise;

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 409, message: "Mint request conflict" });
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(1);

		receipt.resolve({ hash: TX_HASH, blockNumber: 12345 });
		await expect(first).resolves.toEqual({
			transactionHash: TX_HASH,
			blockNumber: "12345",
		});

		mocks.keccak256.mockReturnValue(TX_HASH_2);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH_2,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH_2,
				blockNumber: 12346,
			}),
		});
		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).resolves.toEqual({
			transactionHash: TX_HASH_2,
			blockNumber: "12346",
		});
	});

	it("ブロードキャスト開始後のタイムアウトは送信前ハッシュを保持したpendingにし、同じnonceの再利用をTTL内は拒否する", async () => {
		mocks.provider.broadcastTransaction.mockImplementationOnce(
			() => new Promise(() => undefined),
		);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		const pending = await verifyAndMint(
			ADDRESS,
			1,
			"42",
			VALID_EXPIRY,
			VALID_SIGNATURE,
			CHAIN_ID,
			{ sendTimeoutMs: 5 },
		);
		expect(pending).toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});
		expect(JSON.stringify(pending)).not.toContain(SIGNED_TRANSACTION);
		expect(JSON.stringify(pending)).not.toContain("dummy-relayer-private-key");
		expect(mocks.connectedWallet.populateTransaction).toHaveBeenCalled();
		expect(mocks.connectedWallet.signTransaction).toHaveBeenCalled();
		expect(mocks.keccak256).toHaveBeenCalledWith(SIGNED_TRANSACTION);
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledWith(
			SIGNED_TRANSACTION,
		);
		expect(
			mocks.keccak256.mock.invocationCallOrder[0],
		).toBeLessThan(
			mocks.provider.broadcastTransaction.mock.invocationCallOrder[0],
		);

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 409, message: "Mint request conflict" });
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(1);

		vi.setSystemTime(new Date("2026-05-02T00:01:01.000Z"));
		mocks.keccak256.mockReturnValue(TX_HASH_2);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH_2,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH_2,
				blockNumber: 12346,
			}),
		});
		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).resolves.toEqual({
			transactionHash: TX_HASH_2,
			blockNumber: "12346",
		});
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(2);
	});

	it("レシート待機のタイムアウト・未取得・未確定blockNumberはhashを保持したpendingにし同じnonceを拒否する", async () => {
		const wait = vi.fn().mockRejectedValue(
			Object.assign(new Error("timeout"), { code: "TIMEOUT" }),
		);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait,
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
				{ waitTimeoutMs: 5 },
			),
		).resolves.toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});
		expect(wait).toHaveBeenCalledWith(1, 5);

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 409, message: "Mint request conflict" });
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(1);

		for (const waitResult of [
			null,
			{ hash: TX_HASH_2, blockNumber: null },
		]) {
			vi.resetModules();
			const { verifyAndMint: freshVerifyAndMint } = await import(
				"@/lib/server/signature-service"
			);
			mocks.keccak256.mockReturnValue(TX_HASH_2);
			mocks.provider.broadcastTransaction.mockResolvedValueOnce({
				hash: TX_HASH_2,
				wait: vi.fn().mockResolvedValue(waitResult),
			});
			await expect(
				freshVerifyAndMint(
					ADDRESS,
					1,
					"42",
					VALID_EXPIRY,
					VALID_SIGNATURE,
					CHAIN_ID,
				),
			).resolves.toEqual({
				status: "pending",
				transactionHash: TX_HASH_2,
			});
		}
	});

	it("レシート待機の不明エラーはpendingでhashを保持し、CALL_EXCEPTIONは固定失敗にする", async () => {
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait: vi.fn().mockRejectedValue(
				new Error("rpc error https://secret.example/?key=123"),
			),
		});
		const pending = await verifyAndMint(
			ADDRESS,
			1,
			"42",
			VALID_EXPIRY,
			VALID_SIGNATURE,
			CHAIN_ID,
		);
		expect(pending).toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});
		expect(JSON.stringify(pending)).not.toContain("secret.example");
		expect(JSON.stringify(pending)).not.toContain("key=123");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 409, message: "Mint request conflict" });

		vi.resetModules();
		mocks.provider.broadcastTransaction.mockClear();
		const { verifyAndMint: freshVerifyAndMint } = await import(
			"@/lib/server/signature-service"
		);
		mocks.keccak256.mockReturnValue(TX_HASH);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait: vi.fn().mockRejectedValueOnce(
				Object.assign(new Error("execution reverted"), {
					code: "CALL_EXCEPTION",
				}),
			),
		});
		let caught: unknown;
		try {
			await freshVerifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toMatchObject({
			status: 502,
			message: "Mint transaction failed",
		});
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(1);

		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH,
				blockNumber: 12345,
			}),
		});
		await expect(
			freshVerifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).resolves.toEqual({
			transactionHash: TX_HASH,
			blockNumber: "12345",
		});
	});

	it("ブロードキャストの明確な拒否はpendingにせず固定エラーにし、次要求を許可する", async () => {
		const { verifyAndMint } = await import("@/lib/server/signature-service");
		const rejection = Object.assign(
			new Error("insufficient funds response with secret"),
			{ code: "INSUFFICIENT_FUNDS" },
		);
		mocks.provider.broadcastTransaction.mockRejectedValueOnce(rejection);

		let caught: unknown;
		try {
			await verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			);
		} catch (error) {
			caught = error;
		}
		expect(caught).toMatchObject({
			status: 502,
			message: "Mint transaction failed",
		});
		expect(JSON.stringify(caught)).not.toContain("secret");
		expect(JSON.stringify(caught)).not.toContain(SIGNED_TRANSACTION);
		expect(JSON.stringify(caught)).not.toContain("dummy-relayer-private-key");

		mocks.keccak256.mockReturnValue(TX_HASH_2);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH_2,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH_2,
				blockNumber: 12346,
			}),
		});
		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).resolves.toEqual({
			transactionHash: TX_HASH_2,
			blockNumber: "12346",
		});
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(2);
	});

	it("JSON-RPC UNKNOWN_ERRORは一律確定拒否にせずalready known等もhash付きpendingにする", async () => {
		for (const message of ["execution reverted", "already known"]) {
			vi.resetModules();
			mocks.provider.broadcastTransaction.mockClear();
			const { verifyAndMint } = await import(
				"@/lib/server/signature-service"
			);
			mocks.provider.broadcastTransaction.mockRejectedValueOnce(
				Object.assign(new Error("could not coalesce error"), {
					code: "UNKNOWN_ERROR",
					error: { code: -32000, message },
				}),
			);

			await expect(
				verifyAndMint(
					ADDRESS,
					1,
					"42",
					VALID_EXPIRY,
					VALID_SIGNATURE,
					CHAIN_ID,
				),
			).resolves.toEqual({
				status: "pending",
				transactionHash: TX_HASH,
			});
			await expect(
				verifyAndMint(
					ADDRESS,
					1,
					"42",
					VALID_EXPIRY,
					VALID_SIGNATURE,
					CHAIN_ID,
				),
			).rejects.toMatchObject({
				status: 409,
				message: "Mint request conflict",
			});
		}
	});

	it("ブロードキャストのトランスポートエラーは結果不明としてhash付きpendingにする", async () => {
		mocks.provider.broadcastTransaction.mockRejectedValueOnce(
			new Error("fetch failed https://rpc.secret.example/key"),
		);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		const pending = await verifyAndMint(
			ADDRESS,
			1,
			"42",
			VALID_EXPIRY,
			VALID_SIGNATURE,
			CHAIN_ID,
		);
		expect(pending).toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});
		expect(JSON.stringify(pending)).not.toContain("rpc.secret.example");
		expect(JSON.stringify(pending)).not.toContain(SIGNED_TRANSACTION);

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({ status: 409, message: "Mint request conflict" });
	});

	it("Unknown broadcast時はチェーン単位の短いTTLで別利用者の同relayer nonce送信も防ぐ", async () => {
		mocks.verifyMessage.mockImplementation(
			(_message: unknown, signature: string) =>
				signature === OTHER_SIGNATURE ? OTHER_ADDRESS : ADDRESS,
		);
		mocks.provider.broadcastTransaction.mockImplementationOnce(
			() => new Promise(() => undefined),
		);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
				{ sendTimeoutMs: 5 },
			),
		).resolves.toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});

		await expect(
			verifyAndMint(
				OTHER_ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				OTHER_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({
			status: 409,
			message: "Mint request conflict",
		});
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(1);
		expect(
			mocks.contract.gaslessMint.populateTransaction,
		).toHaveBeenCalledTimes(1);
		expect(mocks.connectedWallet.populateTransaction).toHaveBeenCalledTimes(1);

		vi.setSystemTime(new Date("2026-05-02T00:00:16.000Z"));
		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({
			status: 409,
			message: "Mint request conflict",
		});

		mocks.keccak256.mockReturnValue(TX_HASH_2);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH_2,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH_2,
				blockNumber: 12346,
			}),
		});
		await expect(
			verifyAndMint(
				OTHER_ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				OTHER_SIGNATURE,
				CHAIN_ID,
			),
		).resolves.toEqual({
			transactionHash: TX_HASH_2,
			blockNumber: "12346",
		});
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(2);
	});

	it("既知のbroadcast後の未確定pendingではチェーン全体をブロックしない", async () => {
		mocks.verifyMessage.mockImplementation(
			(_message: unknown, signature: string) =>
				signature === OTHER_SIGNATURE ? OTHER_ADDRESS : ADDRESS,
		);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait: vi.fn().mockRejectedValue(
				Object.assign(new Error("timeout"), { code: "TIMEOUT" }),
			),
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
				{ waitTimeoutMs: 5 },
			),
		).resolves.toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({
			status: 409,
			message: "Mint request conflict",
		});

		mocks.keccak256.mockReturnValue(TX_HASH_2);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH_2,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH_2,
				blockNumber: 12346,
			}),
		});
		await expect(
			verifyAndMint(
				OTHER_ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				OTHER_SIGNATURE,
				CHAIN_ID,
			),
		).resolves.toEqual({
			transactionHash: TX_HASH_2,
			blockNumber: "12346",
		});
	});

	it("総処理deadlineが30秒未満の25秒で設定されている", async () => {
		const { GASLESS_TOTAL_DEADLINE_MS } = await import(
			"@/lib/server/gasless-config"
		);
		expect(GASLESS_TOTAL_DEADLINE_MS).toBe(25_000);
		expect(GASLESS_TOTAL_DEADLINE_MS).toBeLessThan(30_000);
	});

	it("総deadlineはpreflightの長時間RPCを送信前に打ち切る", async () => {
		mocks.provider.getNetwork.mockImplementationOnce(
			() => new Promise(() => undefined),
		);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
				{ totalTimeoutMs: 20, sendTimeoutMs: 8000 },
			),
		).rejects.toMatchObject({
			status: 504,
			message: "Relayer service timeout",
		});
		expect(
			mocks.contract.gaslessMint.populateTransaction,
		).not.toHaveBeenCalled();
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
		expect(mocks.provider.destroy).toHaveBeenCalledTimes(1);
	});

	it("総deadlineの残りが尽きた場合はpopulateを開始せず504固定エラーにする", async () => {
		mocks.provider.getBlock.mockImplementationOnce(async () => {
			vi.setSystemTime(new Date("2026-05-02T00:00:25.100Z"));
			return { timestamp: NOW_SECONDS };
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({
			status: 504,
			message: "Relayer service timeout",
		});
		expect(
			mocks.contract.gaslessMint.populateTransaction,
		).not.toHaveBeenCalled();
		expect(mocks.connectedWallet.populateTransaction).not.toHaveBeenCalled();
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
		expect(mocks.provider.destroy).toHaveBeenCalledTimes(1);
	});

	it("総deadlineはbroadcastのsendTimeoutより優先して制限する", async () => {
		mocks.provider.broadcastTransaction.mockImplementationOnce(
			() => new Promise(() => undefined),
		);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
				{ totalTimeoutMs: 20, sendTimeoutMs: 8000 },
			),
		).resolves.toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(1);
		expect(mocks.provider.destroy).toHaveBeenCalledTimes(1);
	});

	it("broadcast開始後に総deadlineを超過した場合はwaitを開始せずpending hashを返す", async () => {
		const wait = vi.fn().mockResolvedValue({
			hash: TX_HASH,
			blockNumber: 12345,
		});
		mocks.provider.broadcastTransaction.mockImplementationOnce(async () => {
			vi.setSystemTime(new Date("2026-05-02T00:00:25.100Z"));
			return { hash: TX_HASH, wait };
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		const pending = await verifyAndMint(
			ADDRESS,
			1,
			"42",
			VALID_EXPIRY,
			VALID_SIGNATURE,
			CHAIN_ID,
		);

		expect(pending).toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});
		expect(wait).not.toHaveBeenCalled();
		expect(mocks.provider.destroy).toHaveBeenCalledTimes(1);
	});

	it("総deadlineは未解決のwaitを外から打ち切りpending hash・pending追跡・ロック解放を維持する", async () => {
		mocks.verifyMessage.mockImplementation(
			(_message: unknown, signature: string) =>
				signature === OTHER_SIGNATURE ? OTHER_ADDRESS : ADDRESS,
		);
		const wait = vi.fn<(confirmations: number, timeout: number) => Promise<never>>(
			() => new Promise<never>(() => undefined),
		);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH,
			wait,
		});
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		const pending = await verifyAndMint(
			ADDRESS,
			1,
			"42",
			VALID_EXPIRY,
			VALID_SIGNATURE,
			CHAIN_ID,
			{ totalTimeoutMs: 30 },
		);

		expect(pending).toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});
		expect(wait).toHaveBeenCalledTimes(1);
		expect(wait.mock.calls[0][0]).toBe(1);
		expect(wait.mock.calls[0][1]).toBeGreaterThan(0);
		expect(wait.mock.calls[0][1]).toBeLessThanOrEqual(30);
		expect(mocks.provider.destroy).toHaveBeenCalledTimes(1);
		expect(mocks.connectedWallet.signTransaction).toHaveBeenCalled();

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({
			status: 409,
			message: "Mint request conflict",
		});

		mocks.keccak256.mockReturnValue(TX_HASH_2);
		mocks.provider.broadcastTransaction.mockResolvedValueOnce({
			hash: TX_HASH_2,
			wait: vi.fn().mockResolvedValue({
				hash: TX_HASH_2,
				blockNumber: 12346,
			}),
		});
		await expect(
			verifyAndMint(
				OTHER_ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				OTHER_SIGNATURE,
				CHAIN_ID,
			),
		).resolves.toEqual({
			transactionHash: TX_HASH_2,
			blockNumber: "12346",
		});
		expect(mocks.provider.broadcastTransaction).toHaveBeenCalledTimes(2);
	});

	it("曖昧な送信が残る間はmintパラメータでも同じnonceを発行しない", async () => {
		mocks.provider.broadcastTransaction.mockImplementationOnce(
			() => new Promise(() => undefined),
		);
		const { verifyAndMint, getMintParams } = await import(
			"@/lib/server/signature-service"
		);

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
				{ sendTimeoutMs: 5 },
			),
		).resolves.toEqual({
			status: "pending",
			transactionHash: TX_HASH,
		});

		await expect(getMintParams(ADDRESS, 1, CHAIN_ID)).rejects.toMatchObject({
			status: 409,
			message: "Mint request conflict",
		});

		vi.setSystemTime(new Date("2026-05-02T00:01:01.000Z"));
		await expect(getMintParams(ADDRESS, 1, CHAIN_ID)).resolves.toMatchObject({
			nonce: "42",
		});
	});

	it("relayer秘密鍵が未設定なら送信せず503固定エラーにする", async () => {
		delete process.env.RELAYER_PRIVATE_KEY;
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		await expect(
			verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			),
		).rejects.toMatchObject({
			status: 503,
			message: "Relayer is not configured",
		});
		expect(mocks.JsonRpcProvider).not.toHaveBeenCalled();
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});

	it("RPC例外の詳細やURLを固定エラーに含めない", async () => {
		mocks.provider.getNetwork.mockRejectedValue(
			new Error("https://rpc.secret.example/key"),
		);
		const { verifyAndMint } = await import("@/lib/server/signature-service");

		let caught: unknown;
		try {
			await verifyAndMint(
				ADDRESS,
				1,
				"42",
				VALID_EXPIRY,
				VALID_SIGNATURE,
				CHAIN_ID,
			);
		} catch (error) {
			caught = error;
		}

		expect(caught).toMatchObject({
			status: 502,
			message: "Relayer service unavailable",
		});
		expect(JSON.stringify(caught)).not.toContain("rpc.secret.example");
		expect(mocks.provider.broadcastTransaction).not.toHaveBeenCalled();
	});
});
