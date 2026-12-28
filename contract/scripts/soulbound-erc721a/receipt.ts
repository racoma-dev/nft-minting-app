import type { Interface } from "ethers";

export interface BurnEventLog {
	address: string;
	topics: readonly string[];
	data: string;
}

export function hasExpectedBurnEvent(
	contractInterface: Interface,
	contractAddress: string,
	tokenOwner: string,
	tokenId: bigint,
	logs: readonly BurnEventLog[],
): boolean {
	for (const log of logs) {
		if (log.address.toLowerCase() !== contractAddress.toLowerCase()) {
			continue;
		}

		let parsed;
		try {
			parsed = contractInterface.parseLog({
				topics: [...log.topics],
				data: log.data,
			});
		} catch {
			continue;
		}

		if (parsed === null || parsed.name !== "Burned") {
			continue;
		}

		const from = parsed.args[0];
		const burnedTokenId = parsed.args[1];
		if (typeof from !== "string") {
			continue;
		}

		let parsedTokenId: bigint;
		try {
			parsedTokenId = BigInt(burnedTokenId);
		} catch {
			continue;
		}

		if (
			from.toLowerCase() === tokenOwner.toLowerCase() &&
			parsedTokenId === tokenId
		) {
			return true;
		}
	}

	return false;
}
