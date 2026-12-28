import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const serviceMocks = vi.hoisted(() => ({
	getMintParams: vi.fn(),
	verifyAndMint: vi.fn(),
}));

const relayerMocks = vi.hoisted(() => ({
	isRelayerConfigured: vi.fn(),
	getRelayerWallet: vi.fn(),
}));

vi.mock("@/lib/server/signature-service", () => ({
	getMintParams: serviceMocks.getMintParams,
	verifyAndMint: serviceMocks.verifyAndMint,
}));

vi.mock("@/lib/server/relayer-wallet", () => ({
	isRelayerConfigured: relayerMocks.isRelayerConfigured,
	getRelayerWallet: relayerMocks.getRelayerWallet,
}));

const ADDRESS = "0x1111111111111111111111111111111111111111";
const VALID_SIGNATURE = `0x${"ab".repeat(65)}`;
const CHAIN_ID = "11155111";

function futureExpiry(offsetSeconds = 3600) {
	return Math.floor(Date.now() / 1000) + offsetSeconds;
}

function jsonRequest(body: unknown) {
	return new Request("http://localhost/api", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

function rawJsonRequest(body: string) {
	return new Request("http://localhost/api", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body,
	});
}

function validMintParamsBody(overrides: Record<string, unknown> = {}) {
	return {
		address: ADDRESS,
		quantity: 2,
		networkId: CHAIN_ID,
		...overrides,
	};
}

function validMintBody(overrides: Record<string, unknown> = {}) {
	return {
		address: ADDRESS,
		quantity: 1,
		nonce: "42",
		expiry: futureExpiry(),
		signature: VALID_SIGNATURE,
		networkId: CHAIN_ID,
		...overrides,
	};
}

describe("/api/get-mint-params route", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.clearAllMocks();
		process.env.GASLESS_MINT_ENABLED = "true";
		relayerMocks.isRelayerConfigured.mockReturnValue(true);
	});

	afterAll(() => {
		delete process.env.GASLESS_MINT_ENABLED;
	});

	it("Node.js runtime と dynamic route 設定を維持する", async () => {
		const route = await import("@/app/api/get-mint-params/route");

		expect(route.runtime).toBe("nodejs");
		expect(route.dynamic).toBe("force-dynamic");
	});

	it("GASLESS_MINT_ENABLED=true でなければ既定無効として503を返す", async () => {
		for (const value of [undefined, "1", "TRUE", "false"]) {
			vi.resetModules();
			if (value === undefined) {
				delete process.env.GASLESS_MINT_ENABLED;
			} else {
				process.env.GASLESS_MINT_ENABLED = value;
			}
			const { POST } = await import("@/app/api/get-mint-params/route");

			const response = await POST(rawJsonRequest("{"));

			expect(response.status).toBe(503);
			await expect(response.json()).resolves.toEqual({
				error: "Gasless mint is disabled",
				message: "Gasless mint is disabled",
			});
			expect(serviceMocks.getMintParams).not.toHaveBeenCalled();
		}
		process.env.GASLESS_MINT_ENABLED = "true";
	});

	it("relayer設定がなければ入力を参照せず503固定エラーを返す", async () => {
		relayerMocks.isRelayerConfigured.mockReturnValue(false);
		const { POST } = await import("@/app/api/get-mint-params/route");

		const response = await POST(rawJsonRequest("{"));

		expect(response.status).toBe(503);
		await expect(response.json()).resolves.toEqual({
			error: "Relayer is not configured",
			message: "Relayer is not configured",
		});
		expect(serviceMocks.getMintParams).not.toHaveBeenCalled();
	});

	it("mintパラメータを既存JSON形式で返す", async () => {
		serviceMocks.getMintParams.mockResolvedValue({
			nonce: 42n,
			expiry: 1777683600,
			messageToSign: "0xmessagehash",
		});
		const { POST } = await import("@/app/api/get-mint-params/route");

		const response = await POST(
			jsonRequest({
				address: ADDRESS,
				quantity: 2,
				networkId: CHAIN_ID,
			}),
		);

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		await expect(response.json()).resolves.toEqual({
			nonce: "42",
			expiry: 1777683600,
			messageToSign: "0xmessagehash",
		});
		expect(serviceMocks.getMintParams).toHaveBeenCalledWith(
			ADDRESS,
			2,
			CHAIN_ID,
		);
	});

	it("chainId別名を受け入れ、networkIdと一致しない場合は400にする", async () => {
		serviceMocks.getMintParams.mockResolvedValue({
			nonce: 7n,
			expiry: 1777683600,
			messageToSign: "0xmessagehash",
		});
		const { POST } = await import("@/app/api/get-mint-params/route");

		const aliasResponse = await POST(
			jsonRequest({
				address: ADDRESS,
				quantity: 1,
				chainId: CHAIN_ID,
			}),
		);
		expect(aliasResponse.status).toBe(200);

		const bothResponse = await POST(
			jsonRequest({
				address: ADDRESS,
				quantity: 1,
				chainId: CHAIN_ID,
				networkId: CHAIN_ID,
			}),
		);
		expect(bothResponse.status).toBe(200);

		const mismatchResponse = await POST(
			jsonRequest({
				address: ADDRESS,
				quantity: 1,
				chainId: CHAIN_ID,
				networkId: "80002",
			}),
		);
		expect(mismatchResponse.status).toBe(400);
		await expect(mismatchResponse.json()).resolves.toEqual({
			error: "Invalid request",
			message: "Invalid request",
		});
	});

	it("不正JSONを400固定エラーに変換し入力を応答に含めない", async () => {
		const { POST } = await import("@/app/api/get-mint-params/route");

		const response = await POST(
			rawJsonRequest('{"address":"0xsecret","broken":'),
		);

		expect(response.status).toBe(400);
		const responseText = await response.text();
		expect(JSON.parse(responseText)).toEqual({
			error: "Invalid request",
			message: "Invalid request",
		});
		expect(responseText).not.toContain("0xsecret");
		expect(serviceMocks.getMintParams).not.toHaveBeenCalled();
	});

	it("サイズ超過の本文は413で拒否する", async () => {
		const { POST } = await import("@/app/api/get-mint-params/route");

		const response = await POST(
			jsonRequest(
				validMintParamsBody({
					padding: "x".repeat(9000),
				}),
			),
		);

		expect(response.status).toBe(413);
		await expect(response.json()).resolves.toEqual({
			error: "Payload too large",
			message: "Payload too large",
		});
		expect(serviceMocks.getMintParams).not.toHaveBeenCalled();
	});

	it("型・チェーン・アドレス・数量の不正を400で拒否する", async () => {
		const { POST } = await import("@/app/api/get-mint-params/route");
		const invalidBodies: unknown[] = [
			null,
			[],
			"string",
			{ ...validMintParamsBody(), address: 123 },
			{ ...validMintParamsBody(), address: "0x0000000000000000000000000000000000000000" },
			{ ...validMintParamsBody(), quantity: "1" },
			{ ...validMintParamsBody(), quantity: 0 },
			{ ...validMintParamsBody(), quantity: 1.5 },
			{ ...validMintParamsBody(), networkId: "999" },
			{ ...validMintParamsBody(), networkId: "168587773" },
			{ ...validMintParamsBody(), networkId: "97" },
			{ ...validMintParamsBody(), networkId: "__proto__" },
			{ ...validMintParamsBody(), networkId: "constructor" },
		];

		for (const body of invalidBodies) {
			const response = await POST(jsonRequest(body));
			expect(response.status).toBe(400);
		}
		expect(serviceMocks.getMintParams).not.toHaveBeenCalled();
	});

	it("サービス例外の詳細や入力を500固定エラーにしてログにも出さない", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		serviceMocks.getMintParams.mockRejectedValue(
			new Error(
				`boom ${ADDRESS} https://rpc.secret.example/key signature=${VALID_SIGNATURE}`,
			),
		);
		const { POST } = await import("@/app/api/get-mint-params/route");

		const response = await POST(
			jsonRequest({
				address: ADDRESS,
				quantity: 1,
				networkId: CHAIN_ID,
			}),
		);

		expect(response.status).toBe(500);
		const text = await response.text();
		expect(JSON.parse(text)).toEqual({
			error: "Internal server error",
			message: "Internal server error",
		});
		for (const secret of [
			"boom",
			ADDRESS,
			VALID_SIGNATURE,
			"rpc.secret.example",
			"key",
		]) {
			expect(text).not.toContain(secret);
		}
		expect(errorSpy).not.toHaveBeenCalled();
		expect(warnSpy).not.toHaveBeenCalled();
		expect(logSpy).not.toHaveBeenCalled();
		errorSpy.mockRestore();
		warnSpy.mockRestore();
		logSpy.mockRestore();
	});
});

describe("/api/mint route", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.clearAllMocks();
		process.env.GASLESS_MINT_ENABLED = "true";
		relayerMocks.isRelayerConfigured.mockReturnValue(true);
	});

	afterAll(() => {
		delete process.env.GASLESS_MINT_ENABLED;
	});

	it("Node.js runtime、dynamic route、maxDuration設定を維持する", async () => {
		const route = await import("@/app/api/mint/route");

		expect(route.runtime).toBe("nodejs");
		expect(route.dynamic).toBe("force-dynamic");
		expect(route.maxDuration).toBe(30);
	});

	it("既定無効・relayer未設定では503固定エラーを返す", async () => {
		process.env.GASLESS_MINT_ENABLED = "false";
		const { POST } = await import("@/app/api/mint/route");
		const disabledResponse = await POST(jsonRequest(validMintBody()));
		expect(disabledResponse.status).toBe(503);
		await expect(disabledResponse.json()).resolves.toEqual({
			error: "Gasless mint is disabled",
			message: "Gasless mint is disabled",
		});

		vi.resetModules();
		process.env.GASLESS_MINT_ENABLED = "true";
		relayerMocks.isRelayerConfigured.mockReturnValue(false);
		const { POST: POSTWithoutRelayer } = await import(
			"@/app/api/mint/route"
		);
		const relayerResponse = await POSTWithoutRelayer(
			jsonRequest(validMintBody()),
		);
		expect(relayerResponse.status).toBe(503);
		await expect(relayerResponse.json()).resolves.toEqual({
			error: "Relayer is not configured",
			message: "Relayer is not configured",
		});
		expect(serviceMocks.verifyAndMint).not.toHaveBeenCalled();
	});

	it("成功時は既存JSON形式のtransactionHashとblockNumberを返す", async () => {
		serviceMocks.verifyAndMint.mockResolvedValue({
			transactionHash: "0xtx",
			blockNumber: "12345",
		});
		const { POST } = await import("@/app/api/mint/route");

		const response = await POST(
			jsonRequest({
				...validMintBody({ quantity: 1, nonce: "42" }),
				contractAddress: "0x9999999999999999999999999999999999999999",
			}),
		);

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		await expect(response.json()).resolves.toEqual({
			transactionHash: "0xtx",
			blockNumber: "12345",
		});
		expect(serviceMocks.verifyAndMint).toHaveBeenCalledWith(
			ADDRESS,
			1,
			"42",
			expect.any(Number),
			VALID_SIGNATURE,
			CHAIN_ID,
		);
	});

	it("未確定の場合は202とtransactionHashを保持して返す", async () => {
		serviceMocks.verifyAndMint.mockResolvedValue({
			status: "pending",
			transactionHash: "0xpending",
		});
		const { POST } = await import("@/app/api/mint/route");

		const response = await POST(jsonRequest(validMintBody()));

		expect(response.status).toBe(202);
		await expect(response.json()).resolves.toEqual({
			transactionHash: "0xpending",
			blockNumber: null,
			status: "pending",
		});
	});

	it("chainId別名とnetworkId一致を受け入れ、不一致は400にする", async () => {
		serviceMocks.verifyAndMint.mockResolvedValue({
			transactionHash: "0xtx",
			blockNumber: "12345",
		});
		const { POST } = await import("@/app/api/mint/route");

		const alias = await POST(
			jsonRequest({
				...validMintBody(),
				networkId: undefined,
				chainId: CHAIN_ID,
			}),
		);
		expect(alias.status).toBe(200);

		const mismatch = await POST(
			jsonRequest({
				...validMintBody(),
				chainId: CHAIN_ID,
				networkId: "80002",
			}),
		);
		expect(mismatch.status).toBe(400);
	});

	it("不正JSONとサイズ超過を適切なステータスで拒否する", async () => {
		const { POST } = await import("@/app/api/mint/route");

		const invalidJson = await POST(
			rawJsonRequest('{"signature":"0xsecret"'),
		);
		expect(invalidJson.status).toBe(400);
		const invalidJsonText = await invalidJson.text();
		expect(JSON.parse(invalidJsonText)).toEqual({
			error: "Invalid request",
			message: "Invalid request",
		});
		expect(invalidJsonText).not.toContain("0xsecret");

		const oversized = await POST(
			jsonRequest(validMintBody({ padding: "x".repeat(9000) })),
		);
		expect(oversized.status).toBe(413);
		await expect(oversized.json()).resolves.toEqual({
			error: "Payload too large",
			message: "Payload too large",
		});
		expect(serviceMocks.verifyAndMint).not.toHaveBeenCalled();
	});

	it("本文の型・chainId・address・quantity・nonce・expiry・署名形式を検証する", async () => {
		const { POST } = await import("@/app/api/mint/route");
		const valid = validMintBody();
		const invalidBodies: unknown[] = [
			null,
			[],
			"body",
			{ ...valid, address: 1 },
			{ ...valid, address: "not-an-address" },
			{ ...valid, address: "0x0000000000000000000000000000000000000000" },
			{ ...valid, quantity: "1" },
			{ ...valid, quantity: 0 },
			{ ...valid, quantity: 1.25 },
			{ ...valid, quantity: Number.MAX_SAFE_INTEGER + 1 },
			{ ...valid, nonce: 42 },
			{ ...valid, nonce: "-1" },
			{ ...valid, nonce: "abc" },
			{ ...valid, nonce: "0x2a" },
			{ ...valid, expiry: "1893456000" },
			{ ...valid, expiry: 1.5 },
			{ ...valid, expiry: 1 },
			{ ...valid, expiry: futureExpiry(-1) },
			{ ...valid, signature: "0x" },
			{ ...valid, signature: "0x1234" },
			{ ...valid, signature: `0x${"zz".repeat(65)}` },
			{ ...valid, signature: 123 },
			{ ...valid, networkId: "999" },
			{ ...valid, networkId: "168587773" },
			{ ...valid, networkId: "97" },
			{ ...valid, networkId: "__proto__" },
			{ ...valid, networkId: "toString" },
			{ ...valid, chainId: CHAIN_ID, networkId: "80002" },
		];

		for (const body of invalidBodies) {
			const response = await POST(jsonRequest(body));
			expect(response.status).toBe(400);
			const text = await response.text();
			expect(text).not.toContain(ADDRESS);
			expect(text).not.toContain(VALID_SIGNATURE);
		}
		expect(serviceMocks.verifyAndMint).not.toHaveBeenCalled();
	});

	it("サービス例外の詳細・入力・署名・RPC URLを応答やログに出さない", async () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		serviceMocks.verifyAndMint.mockRejectedValue(
			new Error(
				`Invalid signature ${ADDRESS} ${VALID_SIGNATURE} https://rpc.secret.example/key`,
			),
		);
		const { POST } = await import("@/app/api/mint/route");

		const response = await POST(jsonRequest(validMintBody()));

		expect(response.status).toBe(500);
		const text = await response.text();
		expect(JSON.parse(text)).toEqual({
			error: "Internal server error",
			message: "Internal server error",
		});
		for (const secret of [
			"Invalid signature",
			ADDRESS,
			VALID_SIGNATURE,
			"rpc.secret.example",
		]) {
			expect(text).not.toContain(secret);
		}
		expect(errorSpy).not.toHaveBeenCalled();
		expect(warnSpy).not.toHaveBeenCalled();
		expect(logSpy).not.toHaveBeenCalled();
		errorSpy.mockRestore();
		warnSpy.mockRestore();
		logSpy.mockRestore();
	});

	it("サービス層の定型エラーをステータスと固定メッセージで返す", async () => {
		const { GaslessApiError } = await import(
			"@/lib/server/gasless-errors"
		);
		serviceMocks.verifyAndMint.mockRejectedValue(
			new GaslessApiError(409, "Mint request conflict"),
		);
		const { POST } = await import("@/app/api/mint/route");

		const response = await POST(jsonRequest(validMintBody()));

		expect(response.status).toBe(409);
		await expect(response.json()).resolves.toEqual({
			error: "Mint request conflict",
			message: "Mint request conflict",
		});
	});
});
