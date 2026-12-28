export type FailureStage =
	| "設定"
	| "送信"
	| "送信/確認"
	| "確認"
	| "検証"
	| "読取"
	| "署名"
	| "内部";

export function reportFailure(stage: FailureStage, message: string): void {
	console.error(`🔴 [${stage}] ${message}`);
	process.exitCode = 1;
}

export interface ExplicitDeploymentIdResult {
	ok: boolean;
	deploymentId?: string;
}

const IGNITION_DEPLOYMENT_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

export function resolveExplicitDeploymentId(): ExplicitDeploymentIdResult {
	const raw = process.env.IGNITION_DEPLOYMENT_ID;
	if (raw === undefined || raw.trim() === "") {
		return { ok: true, deploymentId: undefined };
	}

	const deploymentId = raw.trim();
	if (!IGNITION_DEPLOYMENT_ID_PATTERN.test(deploymentId)) {
		return { ok: false };
	}

	return { ok: true, deploymentId };
}

export function deploymentIdOption(
	deploymentId: string | undefined,
): { deploymentId?: string } {
	return deploymentId === undefined ? {} : { deploymentId };
}

// Official Etherscan V2 chainlist status=1 chains among the configured testnets.
const ETHERSCAN_V2_SUPPORTED_CHAIN_IDS = new Set<number>([
	11155111, // Sepolia
	97, // BSC Testnet
	80002, // Polygon Amoy
	84532, // Base Sepolia
	421614, // Arbitrum Sepolia
	59141, // Linea Sepolia
	11155420, // Optimism Sepolia
]);

export function isEtherscanV2SupportedChain(
	chainId: number | undefined,
): boolean {
	return chainId !== undefined && ETHERSCAN_V2_SUPPORTED_CHAIN_IDS.has(chainId);
}
