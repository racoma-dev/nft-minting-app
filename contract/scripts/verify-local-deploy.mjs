import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const contractRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"..",
);
const hardhatCli = path.join(
	contractRoot,
	"node_modules",
	"hardhat",
	"internal",
	"cli",
	"bootstrap.js",
);
const localRelayerAddress = "0x000000000000000000000000000000000000dEaD";

const deployScripts = [
	"scripts/erc721a/deploy.ts",
	"scripts/gasless-erc721a/deploy.ts",
	"scripts/soulbound-erc721a/deploy.ts",
];

for (const script of deployScripts) {
	console.log(`\n▶ Verifying local deployment: ${script}`);
	const result = spawnSync(
		process.execPath,
		[hardhatCli, "run", script, "--network", "hardhat"],
		{
			cwd: contractRoot,
			env: {
				...process.env,
				RELAYER_ADDRESS: localRelayerAddress,
			},
			stdio: "inherit",
		},
	);

	if (result.error) {
		console.error("🔴 [実行] Failed to start local deployment verification.");
		process.exit(1);
	}
	if (result.status !== 0) {
		console.error(
			`🔴 [ローカル検証] Local deployment verification failed: ${script}`,
		);
		process.exit(result.status ?? 1);
	}
}

console.log("\n🟢 All local deployment verifications passed.");
