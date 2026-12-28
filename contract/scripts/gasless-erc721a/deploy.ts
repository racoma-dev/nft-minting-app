import { getAddress, isAddress, ZeroAddress } from "ethers";
import hre from "hardhat";
import GaslessERC721AModule, {
	GASLESS_ERC721A_PARAMS,
} from "../../ignition/modules/gasless-erc721a/deploy";
import {
	deploymentIdOption,
	isEtherscanV2SupportedChain,
	reportFailure,
	resolveExplicitDeploymentId,
} from "../lib/cli";
import { getCreationGasCostInEth } from "../lib/deployment";

function resolveInitialRelayer(): string | undefined {
	const raw = process.env.RELAYER_ADDRESS;
	if (typeof raw !== "string" || raw.trim() === "") {
		return undefined;
	}
	const trimmed = raw.trim();
	if (!isAddress(trimmed)) {
		return undefined;
	}
	const relayerAddress = getAddress(trimmed);
	if (relayerAddress === ZeroAddress) {
		return undefined;
	}
	return relayerAddress;
}

async function main() {
	console.log("🟢 Deploying contracts...\n");

	const deploymentIdResult = resolveExplicitDeploymentId();
	if (!deploymentIdResult.ok) {
		reportFailure(
			"設定",
			"IGNITION_DEPLOYMENT_ID must start with a letter and contain only letters, numbers, hyphens, or underscores.",
		);
		return;
	}
	const deploymentId = deploymentIdResult.deploymentId;
	if (deploymentId !== undefined) {
		console.log(`🆔 Ignition deployment ID: ${deploymentId}\n`);
	}

	const {
		CONTRACT_NAME,
		CONTRACT_SYMBOL,
		INITIAL_BASE_URI,
		MAX_SUPPLY,
		MAX_MINT_PER_ADDRESS,
	} = GASLESS_ERC721A_PARAMS;

	const relayerAddress = resolveInitialRelayer();
	if (relayerAddress === undefined) {
		reportFailure(
			"設定",
			"RELAYER_ADDRESS is required and must be a non-zero valid EVM address.",
		);
		return;
	}

	const networkName = hre.network.name;
	if (networkName === "hardhat") {
		console.log(
			"ℹ️  Using the in-process Hardhat network (local only, not persistent).\n",
		);
	}

	const deployStartTime = Date.now();

	// デプロイ
	let GaslessERC721A;
	try {
		const deployResult = await hre.ignition.deploy(GaslessERC721AModule, {
			parameters: {
				GaslessERC721AModule: { initialRelayer: relayerAddress },
			},
			...deploymentIdOption(deploymentId),
		});
		GaslessERC721A = deployResult.GaslessERC721A;
		console.log("🟢 Contract deployed successfully.\n");
	} catch {
		reportFailure("送信/確認", "Contract deployment failed.");
		return;
	}

	// コントラクトアドレス取得
	let contractAddress;
	try {
		contractAddress = await GaslessERC721A.getAddress();
	} catch {
		reportFailure("確認", "Failed to get contract address.");
		return;
	}

	// ガス代計算（作成レシートの contractAddress が一致した場合のみ表示）
	const gasCostInEth = await getCreationGasCostInEth(contractAddress);

	// デプロイ時間
	const deployEndTime = Date.now();
	const deployTime = (deployEndTime - deployStartTime) / 1000;

	console.log("------------------------------------------------------------\n");
	console.log(`🔍 GaslessERC721A deployed to: ${contractAddress}`);
	console.log(`🔍 Deployed on network: ${networkName}`);
	if (deploymentId !== undefined) {
		console.log(`🔍 Ignition deployment ID: ${deploymentId}`);
	}
	console.log(`🔍 Initial relayer: ${relayerAddress}`);
	if (gasCostInEth !== undefined) {
		console.log(`🔍 Gas cost: ${gasCostInEth} ETH`);
	}
	console.log(`🔍 Deployment time: ${deployTime.toFixed(2)} seconds \n`);
	console.log("------------------------------------------------------------\n");

	// デプロイ後に1分待機（Etherscan V2 対応チェーンのみ既定検証）
	if (networkName !== "localhost" && networkName !== "hardhat") {
		if (!isEtherscanV2SupportedChain(hre.network.config.chainId)) {
			console.log(
				"⚠️  [検証] Automatic verification skipped: this network is not supported by Etherscan V2.\n",
			);
		} else {
			const waitTime = 60;
			console.log(
				`⏱ Waiting for ${waitTime} seconds before starting verification...\n`,
			);
			await new Promise((resolve) => setTimeout(resolve, waitTime * 1000));

			let verificationPassed = false;
			try {
				for (let i = 0; i < 3; i++) {
					try {
						if (i > 0) {
							console.log(
								"⏱ Waiting for 1 minutes before re-attempting verification...\n",
							);
							await new Promise((resolve) => setTimeout(resolve, 60000));
						}

						console.log("🟢 Starting contract verification...\n");
						await hre.run("verify:verify", {
							address: await GaslessERC721A.getAddress(),
							constructorArguments: [
								CONTRACT_NAME,
								CONTRACT_SYMBOL,
								INITIAL_BASE_URI,
								MAX_SUPPLY,
								MAX_MINT_PER_ADDRESS,
								relayerAddress,
							],
						});
						console.log("🟢 Contract verified successfully\n");
						verificationPassed = true;
						break;
					} catch {
						console.error("🔴 [検証] Failed to verify contract.\n");
					}
				}
			} catch {
				reportFailure("検証", "Unexpected error during contract verification.");
				return;
			}

			if (!verificationPassed) {
				reportFailure(
					"検証",
					"Contract verification failed after 3 attempts.",
				);
			}

			const explorerURLKey = `${networkName.toUpperCase()}_EXPLORER_URL`;
			const explorerURL = process.env[explorerURLKey];
			if (explorerURL) {
				console.log(
					`🟢 View contract on explorer: ${explorerURL}/${await GaslessERC721A.getAddress()}\n`,
				);
			} else {
				console.log(
					`❌ Explorer URL for network '${networkName}' not found in .env\n`,
				);
			}
		}
	}
}

main().catch(() => {
	reportFailure("内部", "Unexpected error during deployment.");
});
