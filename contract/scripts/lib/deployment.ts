import hre from "hardhat";

export async function getCreationGasCostInEth(
	contractAddress: string,
): Promise<string | undefined> {
	try {
		const blockNumber = await hre.ethers.provider.getBlockNumber();
		const logs = await hre.ethers.provider.getLogs({
			address: contractAddress,
			fromBlock: Math.max(0, blockNumber - 10),
			toBlock: "latest",
		});

		for (const log of logs) {
			const receipt = await hre.ethers.provider.getTransactionReceipt(
				log.transactionHash,
			);
			if (
				!receipt ||
				receipt.status !== 1 ||
				!receipt.contractAddress ||
				receipt.contractAddress.toLowerCase() !== contractAddress.toLowerCase()
			) {
				continue;
			}
			return hre.ethers.formatEther(receipt.gasUsed * receipt.gasPrice);
		}
	} catch {
		// Gas cost display is optional; omit it when it cannot be confirmed.
	}

	return undefined;
}
