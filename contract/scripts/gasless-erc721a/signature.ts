import { ethers } from "ethers";

export const GASLESS_MINT_MESSAGE_TYPES = [
	"address",
	"address",
	"uint256",
	"uint256",
	"uint256",
	"address",
] as const;

export interface GaslessMintMessageParams {
	relayer: string;
	signer: string;
	quantity: bigint | number;
	nonce: bigint | number;
	expiry: bigint | number;
	contractAddress: string;
}

export function buildGaslessMintMessageHash({
	relayer,
	signer,
	quantity,
	nonce,
	expiry,
	contractAddress,
}: GaslessMintMessageParams): string {
	return ethers.solidityPackedKeccak256(
		[...GASLESS_MINT_MESSAGE_TYPES],
		[relayer, signer, quantity, nonce, expiry, contractAddress],
	);
}
