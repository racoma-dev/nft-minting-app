import { ethers, network } from "hardhat";
import type { SoulboundERC721A } from "../../typechain-types";
import { reportFailure } from "../lib/cli";
import { hasExpectedBurnEvent } from "./receipt";

function parseTokenId(raw: string): bigint | undefined {
	const trimmed = raw.trim();
	if (!/^[0-9]+$/.test(trimmed)) {
		return undefined;
	}
	const tokenId = BigInt(trimmed);
	if (tokenId <= 0n || tokenId > (1n << 256n) - 1n) {
		return undefined;
	}
	return tokenId;
}

async function main() {
	const ownerPrivateKey = process.env.DEPLOYER_KEY;
	const contractAddress = process.env.CONTRACT_ADDRESS;
	const burnTokenIdRaw = process.env.BURN_TOKEN_ID;

	if (!ownerPrivateKey || !contractAddress || !burnTokenIdRaw) {
		reportFailure(
			"設定",
			"Missing required environment variables: DEPLOYER_KEY, CONTRACT_ADDRESS, BURN_TOKEN_ID.",
		);
		return;
	}

	if (!ethers.isAddress(contractAddress)) {
		reportFailure("設定", "CONTRACT_ADDRESS must be a valid EVM address.");
		return;
	}

	const tokenId = parseTokenId(burnTokenIdRaw);
	if (tokenId === undefined) {
		reportFailure(
			"設定",
			"BURN_TOKEN_ID must be a positive integer within the uint256 range.",
		);
		return;
	}

	let ownerWallet;
	try {
		ownerWallet = new ethers.Wallet(ownerPrivateKey, ethers.provider);
	} catch {
		reportFailure(
			"設定",
			"Owner wallet could not be initialized from DEPLOYER_KEY.",
		);
		return;
	}

	const ownerAddress = await ownerWallet.getAddress();

	let connectedNetwork;
	try {
		connectedNetwork = await ethers.provider.getNetwork();
	} catch {
		reportFailure("読取", "Could not determine the connected network.");
		return;
	}

	const configuredChainId = network.config.chainId;
	if (
		configuredChainId !== undefined &&
		connectedNetwork.chainId !== BigInt(configuredChainId)
	) {
		reportFailure(
			"設定",
			"Connected network does not match the configured target network.",
		);
		return;
	}

	let contractCode;
	try {
		contractCode = await ethers.provider.getCode(contractAddress);
	} catch {
		reportFailure(
			"読取",
			"Could not read contract code from the target network.",
		);
		return;
	}
	if (!contractCode || contractCode === "0x") {
		reportFailure(
			"設定",
			"No contract code exists at CONTRACT_ADDRESS on the target network.",
		);
		return;
	}

	// コントラクトのインスタンスを取得
	const SoulboundERC721AFactory =
		await ethers.getContractFactory("SoulboundERC721A");
	const contract = SoulboundERC721AFactory.attach(
		contractAddress,
	) as SoulboundERC721A;

	let tokenOwner;
	try {
		tokenOwner = await contract.ownerOf(tokenId);
	} catch {
		reportFailure(
			"読取",
			"Token ownership could not be verified with ownerOf.",
		);
		return;
	}
	if (!ethers.isAddress(tokenOwner) || tokenOwner === ethers.ZeroAddress) {
		reportFailure("読取", "ownerOf returned an invalid token owner.");
		return;
	}

	console.log("------------------------------------------------------------\n");
	console.log(`🌐 Network: ${network.name} (chainId: ${connectedNetwork.chainId})`);
	console.log(`📄 Contract: ${contractAddress}`);
	console.log(`🔥 Burn token ID: ${tokenId.toString()}`);
	console.log(`👤 Owner address: ${ownerAddress}`);
	console.log(`👤 Token owner: ${tokenOwner}\n`);
	console.log("------------------------------------------------------------\n");

	let tx;
	try {
		// バーンを実行
		tx = await contract.connect(ownerWallet).burnByOwner(tokenId);
	} catch {
		reportFailure("送信", "Burn transaction could not be sent.");
		return;
	}

	console.log(
		`⏱  Burn transaction for token ${tokenId.toString()} sent. Waiting for confirmation...\n`,
	);

	let receipt;
	try {
		receipt = await tx.wait();
	} catch {
		reportFailure("確認", "Burn transaction confirmation failed.");
		return;
	}

	if (!receipt || receipt.status !== 1) {
		reportFailure(
			"確認",
			`Transaction failed or was not mined successfully for token ${tokenId.toString()}.`,
		);
		return;
	}

	if (
		!hasExpectedBurnEvent(
			contract.interface,
			contractAddress,
			tokenOwner,
			tokenId,
			receipt.logs,
		)
	) {
		reportFailure(
			"確認",
			`Burn transaction did not emit the expected Burned event for token ${tokenId.toString()}.`,
		);
		return;
	}

	console.log(`🟢 Burn successful for token ${tokenId.toString()}\n`);

	const gasPrice = receipt.gasPrice;
	const gasUsed = receipt.gasUsed;
	const gasCostWei = gasPrice * gasUsed;
	const gasCostEth = ethers.formatEther(gasCostWei);

	console.log("------------------------------------------------------------\n");
	console.log("🔍 Transaction hash:", tx.hash);
	console.log(`🔍 Gas cost: ${gasCostEth} ETH`);
	console.log(`🔍 Gas used: ${gasUsed.toString()}`);
	console.log(`🔍 Gas price: ${ethers.formatUnits(gasPrice, "gwei")} gwei\n`);
	console.log("------------------------------------------------------------\n");
}

main().catch(() => {
	reportFailure("内部", "Unexpected error during burning.");
});
