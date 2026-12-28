import type { InterfaceAbi } from "ethers";
import { gaslessERC721AbiMap } from "@/config/abi-map";
import { networkConfig } from "@/config/network-config";

export interface GaslessNetworkConfig {
	chainId: string;
	rpcUrl: string;
	contractAddress: string;
	abi: InterfaceAbi;
}

// Blast Sepolia is retired. BSC remains unsupported while its config address/ABI is empty.
const RETIRED_GASLESS_CHAIN_IDS = new Set(["168587773"]);
const ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;
const DECIMAL_CHAIN_ID_PATTERN = /^[1-9][0-9]*$/;

export const GASLESS_SIGNATURE_VALIDITY_SECONDS = 3600;
export const GASLESS_MAX_REQUEST_BODY_BYTES = 8 * 1024;
export const GASLESS_TOTAL_DEADLINE_MS = 25_000;
export const GASLESS_PREFLIGHT_TIMEOUT_MS = 8_000;
export const GASLESS_SEND_TIMEOUT_MS = 8_000;
export const GASLESS_TX_WAIT_TIMEOUT_MS = 12_000;
export const GASLESS_PENDING_SEND_TTL_MS = 60_000;
export const GASLESS_PENDING_SEND_MAX_TTL_MS = 300_000;
export const GASLESS_MAX_TRACKED_PENDING_SENDS = 1024;
export const GASLESS_CHAIN_UNKNOWN_BROADCAST_TTL_MS = 15_000;
export const GASLESS_CHAIN_UNKNOWN_BROADCAST_MAX_TTL_MS = 60_000;
export const GASLESS_MAX_CHAIN_BROADCAST_BLOCKS = 256;

function hasOwn(object: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(object, key);
}

function buildGaslessNetworks(): Map<string, GaslessNetworkConfig> {
	const networks = new Map<string, GaslessNetworkConfig>();

	for (const network of networkConfig) {
		const chainId = network?.networkId;
		if (
			typeof chainId !== "string" ||
			!DECIMAL_CHAIN_ID_PATTERN.test(chainId) ||
			RETIRED_GASLESS_CHAIN_IDS.has(chainId)
		) {
			continue;
		}

		const contractAddress = network.gaslessMintCollectionAddress;
		const rpcUrl = network.rpcUrl;
		if (
			typeof contractAddress !== "string" ||
			!ADDRESS_PATTERN.test(contractAddress) ||
			typeof rpcUrl !== "string" ||
			rpcUrl.length === 0
		) {
			continue;
		}

		if (!hasOwn(gaslessERC721AbiMap, chainId)) {
			continue;
		}

		const artifact = gaslessERC721AbiMap[chainId] as
			| { abi?: unknown }
			| null
			| undefined;
		if (!artifact || typeof artifact !== "object" || !Array.isArray(artifact.abi)) {
			continue;
		}

		networks.set(chainId, {
			chainId,
			rpcUrl,
			contractAddress,
			abi: artifact.abi as InterfaceAbi,
		});
	}

	return networks;
}

const gaslessNetworks = buildGaslessNetworks();

export function getGaslessNetwork(
	chainId: string,
): GaslessNetworkConfig | undefined {
	if (typeof chainId !== "string") {
		return undefined;
	}
	return gaslessNetworks.get(chainId);
}

export function isGaslessMintEnabled(): boolean {
	return process.env.GASLESS_MINT_ENABLED === "true";
}
