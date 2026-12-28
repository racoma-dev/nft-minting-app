import { ethers } from "ethers";
import { gaslessErrors } from "./gasless-errors";

function getRelayerPrivateKey(): string | undefined {
	const privateKey = process.env.RELAYER_PRIVATE_KEY;
	if (typeof privateKey !== "string") {
		return undefined;
	}

	const trimmed = privateKey.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}

export const isRelayerConfigured = (): boolean => {
	return getRelayerPrivateKey() !== undefined;
};

export const getRelayerWallet = () => {
	const privateKey = getRelayerPrivateKey();
	if (!privateKey) {
		throw gaslessErrors.relayerConfig();
	}

	try {
		return new ethers.Wallet(privateKey);
	} catch {
		throw gaslessErrors.relayerConfig();
	}
};
