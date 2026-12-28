import { soulboundERC721AbiMap } from "@/config/abi-map";
import type { NetworkConfig } from "@/config/network-config";
import { useWeb3ModalAccount } from "@/context/web3modal";
import { ethers } from "ethers";
import { useCallback, useEffect, useState } from "react";

export function useContractData(network: NetworkConfig | undefined) {
	const [maxSupply, setMaxSupply] = useState<number | null>(null);
	const [totalSupply, setTotalSupply] = useState<number | null>(null);
	const [remainingTotalSupply, setRemainingTotalSupply] = useState<
		number | null
	>(null);
	const [remainingMintAmount, setRemainingMintAmount] = useState<number | null>(
		null,
	);
	const [error, setError] = useState<string | null>(null);
	const { address } = useWeb3ModalAccount();

	const fetchSupplyData = useCallback(async () => {
		if (!network) {
			console.log("Network not available");
			return;
		}

		try {
			const provider = new ethers.JsonRpcProvider(network.rpcUrl);
			const contractModule = soulboundERC721AbiMap[network.networkId];

			if (!contractModule || !network.soulboundCollectionAddress) {
				throw new Error("Contract information is missing");
			}

			const contract = new ethers.Contract(
				network.soulboundCollectionAddress,
				contractModule.abi,
				provider,
			);

			const [maxSupply, totalSupply, remainingTotalSupply] =
				await Promise.all([
					contract.maxSupply(),
					contract.totalSupply(),
					contract.remainingTotalSupply(),
				]);

			setMaxSupply(Number(maxSupply));
			setTotalSupply(Number(totalSupply));
			setRemainingTotalSupply(Number(remainingTotalSupply));

			if (address) {
				const remainingMintAmountForUser =
					await contract.remainingMintAmount(address);
				setRemainingMintAmount(Number(remainingMintAmountForUser));
			} else {
				setRemainingMintAmount(null);
			}

			setError(null);
		} catch (error) {
			console.error("Failed to fetch contract data:", error);
			setError("Failed to load contract data");
		}
	}, [network, address]);

	useEffect(() => {
		fetchSupplyData();
	}, [fetchSupplyData]);

	const updateTotalSupply = useCallback(async () => {
		if (!network) return;

		try {
			const provider = new ethers.JsonRpcProvider(network.rpcUrl);
			const contractModule = soulboundERC721AbiMap[network.networkId];

			if (!contractModule || !network.soulboundCollectionAddress) {
				throw new Error("Contract information is missing");
			}

			const contract = new ethers.Contract(
				network.soulboundCollectionAddress,
				contractModule.abi,
				provider,
			);

			const [totalSupply, remainingTotalSupply] = await Promise.all([
				contract.totalSupply(),
				contract.remainingTotalSupply(),
			]);
			setTotalSupply(Number(totalSupply));
			setRemainingTotalSupply(Number(remainingTotalSupply));

			if (address) {
				const remainingMintAmountForUser =
					await contract.remainingMintAmount(address);
				setRemainingMintAmount(Number(remainingMintAmountForUser));
			}
		} catch (error) {
			console.error("Failed to update supply data:", error);
			setError("Failed to update supply data");
		}
	}, [network, address]);

	return {
		maxSupply,
		totalSupply,
		remainingTotalSupply,
		remainingMintAmount,
		error,
		updateTotalSupply,
		fetchSupplyData,
	};
}
