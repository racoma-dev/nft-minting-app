import { ethers } from "hardhat";
import type { GaslessERC721A } from "../../typechain-types";
import { reportFailure } from "../lib/cli";
import { buildGaslessMintMessageHash } from "./signature";

async function main() {
	const relayerPrivateKey = process.env.RELAYER_PRIVATE_KEY;
	const userPrivateKey = process.env.USER_PRIVATE_KEY;
	const contractAddress = process.env.CONTRACT_ADDRESS;

	if (!userPrivateKey || !relayerPrivateKey || !contractAddress) {
		reportFailure(
			"設定",
			"Missing required environment variables: USER_PRIVATE_KEY, RELAYER_PRIVATE_KEY, CONTRACT_ADDRESS.",
		);
		return;
	}

	if (!ethers.isAddress(contractAddress)) {
		reportFailure("設定", "CONTRACT_ADDRESS must be a valid EVM address.");
		return;
	}

	const quantity = 1; // ミントするNFTの数

	let userWallet;
	let relayerWallet;
	try {
		userWallet = new ethers.Wallet(userPrivateKey, ethers.provider);
		relayerWallet = new ethers.Wallet(relayerPrivateKey, ethers.provider);
	} catch {
		reportFailure(
			"設定",
			"Wallet credentials could not be initialized from the environment.",
		);
		return;
	}

	const userAddress = await userWallet.getAddress();
	const relayerAddress = await relayerWallet.getAddress();

	const GaslessERC721AFactory = await ethers.getContractFactory(
		"GaslessERC721A",
		relayerWallet,
	);
	const contract = GaslessERC721AFactory.attach(
		contractAddress,
	) as GaslessERC721A;

	let nonce;
	try {
		nonce = await contract.nonces(userAddress);
	} catch {
		reportFailure("読取", "Could not read the current nonce from the contract.");
		return;
	}

	const expiry = Math.floor(Date.now() / 1000) + 3600;
	let signature;
	try {
		// 署名を生成（コントラクトの verifySignature と同じ項目順）
		const messageHash = buildGaslessMintMessageHash({
			relayer: relayerAddress,
			signer: userAddress,
			quantity,
			nonce,
			expiry,
			contractAddress,
		});
		signature = await userWallet.signMessage(
			ethers.getBytes(messageHash),
		);
	} catch {
		reportFailure("署名", "Could not create the gasless mint signature.");
		return;
	}

	console.log("------------------------------------------------------------\n");
	console.log("⏳ Expiry:", new Date(expiry * 1000).toLocaleString(), "\n");
	console.log("------------------------------------------------------------\n");

	let tx;
	try {
		// ガスレスミントを実行
		tx = await contract
			.connect(relayerWallet)
			.gaslessMint(userAddress, quantity, nonce, expiry, signature);
	} catch {
		reportFailure("送信", "Mint transaction could not be sent.");
		return;
	}

	console.log("⏱  Minting transaction sent. Waiting for confirmation...\n");

	let receipt;
	try {
		receipt = await tx.wait();
	} catch {
		reportFailure("確認", "Mint transaction confirmation failed.");
		return;
	}

	if (!receipt || receipt.status !== 1) {
		reportFailure(
			"確認",
			"Transaction failed or was not mined successfully.",
		);
		return;
	}

	console.log("🟢 Minting successful\n");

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
	reportFailure("内部", "Unexpected error during minting.");
});
