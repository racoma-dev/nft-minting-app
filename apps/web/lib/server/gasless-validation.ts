import { ethers } from "ethers";
import { GASLESS_MAX_REQUEST_BODY_BYTES } from "./gasless-config";
import { gaslessErrors, isGaslessApiError } from "./gasless-errors";

const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const SIGNATURE_PATTERN = /^0x[0-9a-fA-F]{130}$/;
const DECIMAL_UINT_PATTERN = /^(0|[1-9][0-9]{0,77})$/;
const UINT256_MAX = (1n << 256n) - 1n;

export interface MintParamsInput {
	chainId: string;
	address: string;
	quantity: number;
}

export interface MintRequestInput extends MintParamsInput {
	nonce: string;
	expiry: number;
	signature: string;
}

function hasOwn(object: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(object, key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readJsonBody(
	request: Request,
	maxBytes = GASLESS_MAX_REQUEST_BODY_BYTES,
): Promise<unknown> {
	const contentLengthHeader = request.headers.get("content-length");
	if (contentLengthHeader !== null) {
		if (!/^[0-9]+$/.test(contentLengthHeader)) {
			throw gaslessErrors.invalidRequest();
		}
		if (Number(contentLengthHeader) > maxBytes) {
			throw gaslessErrors.payloadTooLarge();
		}
	}

	if (!request.body) {
		throw gaslessErrors.invalidRequest();
	}

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			if (!value) {
				continue;
			}

			totalBytes += value.byteLength;
			if (totalBytes > maxBytes) {
				await reader.cancel().catch(() => undefined);
				throw gaslessErrors.payloadTooLarge();
			}
			chunks.push(value);
		}
	} catch (error) {
		if (isGaslessApiError(error)) {
			throw error;
		}
		await reader.cancel().catch(() => undefined);
		throw gaslessErrors.invalidRequest();
	}

	const bodyBytes = new Uint8Array(totalBytes);
	let offset = 0;
	for (const chunk of chunks) {
		bodyBytes.set(chunk, offset);
		offset += chunk.byteLength;
	}

	let bodyText: string;
	try {
		bodyText = new TextDecoder("utf-8", { fatal: true }).decode(bodyBytes);
	} catch {
		throw gaslessErrors.invalidRequest();
	}

	try {
		return JSON.parse(bodyText);
	} catch {
		throw gaslessErrors.invalidRequest();
	}
}

function parseChainId(value: unknown): string {
	if (typeof value === "string") {
		if (DECIMAL_UINT_PATTERN.test(value)) {
			const chainId = BigInt(value);
			if (chainId > 0n && chainId <= UINT256_MAX) {
				return chainId.toString();
			}
		}
	} else if (
		typeof value === "number" &&
		Number.isSafeInteger(value) &&
		value > 0
	) {
		return String(value);
	}

	throw gaslessErrors.invalidRequest();
}

function extractChainId(body: Record<string, unknown>): string {
	const hasChainId =
		hasOwn(body, "chainId") && body.chainId !== undefined;
	const hasNetworkId =
		hasOwn(body, "networkId") && body.networkId !== undefined;

	if (!hasChainId && !hasNetworkId) {
		throw gaslessErrors.invalidRequest();
	}

	const chainId = hasChainId
		? parseChainId(body.chainId)
		: parseChainId(body.networkId);

	if (hasChainId && hasNetworkId) {
		const networkId = parseChainId(body.networkId);
		if (networkId !== chainId) {
			throw gaslessErrors.invalidRequest();
		}
	}

	return chainId;
}

function validateAddress(value: unknown): string {
	if (typeof value !== "string" || !ADDRESS_PATTERN.test(value)) {
		throw gaslessErrors.invalidRequest();
	}

	if (value.toLowerCase() === ZERO_ADDRESS) {
		throw gaslessErrors.invalidRequest();
	}

	let valid = false;
	try {
		valid = ethers.isAddress(value);
	} catch {
		valid = false;
	}
	if (!valid) {
		throw gaslessErrors.invalidRequest();
	}

	return value;
}

function validateQuantity(value: unknown): number {
	if (
		typeof value !== "number" ||
		!Number.isSafeInteger(value) ||
		value <= 0
	) {
		throw gaslessErrors.invalidRequest();
	}
	return value;
}

function validateNonce(value: unknown): string {
	if (typeof value !== "string" || !DECIMAL_UINT_PATTERN.test(value)) {
		throw gaslessErrors.invalidRequest();
	}

	const nonce = BigInt(value);
	if (nonce > UINT256_MAX) {
		throw gaslessErrors.invalidRequest();
	}
	return nonce.toString();
}

function validateExpiry(
	value: unknown,
	nowSeconds = Math.floor(Date.now() / 1000),
): number {
	if (
		typeof value !== "number" ||
		!Number.isSafeInteger(value) ||
		value <= 0
	) {
		throw gaslessErrors.invalidRequest();
	}

	if (value <= nowSeconds) {
		throw gaslessErrors.expired();
	}
	return value;
}

function validateSignature(value: unknown): string {
	if (typeof value !== "string" || !SIGNATURE_PATTERN.test(value)) {
		throw gaslessErrors.invalidSignature();
	}
	return value;
}

export function parseGetMintParamsRequest(body: unknown): MintParamsInput {
	if (!isPlainRecord(body)) {
		throw gaslessErrors.invalidRequest();
	}

	return {
		chainId: extractChainId(body),
		address: validateAddress(body.address),
		quantity: validateQuantity(body.quantity),
	};
}

export function parseMintRequest(body: unknown): MintRequestInput {
	if (!isPlainRecord(body)) {
		throw gaslessErrors.invalidRequest();
	}

	return {
		chainId: extractChainId(body),
		address: validateAddress(body.address),
		quantity: validateQuantity(body.quantity),
		nonce: validateNonce(body.nonce),
		expiry: validateExpiry(body.expiry),
		signature: validateSignature(body.signature),
	};
}

export function validateMintParamsInput(
	address: unknown,
	quantity: unknown,
	chainId: unknown,
): MintParamsInput {
	return {
		address: validateAddress(address),
		quantity: validateQuantity(quantity),
		chainId: parseChainId(chainId),
	};
}

export function validateMintRequestInput(
	address: unknown,
	quantity: unknown,
	nonce: unknown,
	expiry: unknown,
	signature: unknown,
	chainId: unknown,
): MintRequestInput {
	return {
		address: validateAddress(address),
		quantity: validateQuantity(quantity),
		chainId: parseChainId(chainId),
		nonce: validateNonce(nonce),
		expiry: validateExpiry(expiry),
		signature: validateSignature(signature),
	};
}
