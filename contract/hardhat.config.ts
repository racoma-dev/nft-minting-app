import { config as dotEnvConfig } from "dotenv";
dotEnvConfig();
import type { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

const accounts = process.env.DEPLOYER_KEY
	? [`0x${process.env.DEPLOYER_KEY}`]
	: [];

const config: HardhatUserConfig = {
	solidity: "0.8.24",
	networks: {
		hardhat: {},
		sepolia: {
			chainId: 11155111,
			url: process.env.SEPOLIA_RPC_URL || process.env.SEPOLIA_ALCHEMY_KEY || "",
			accounts,
		},
		amoy: {
			chainId: 80002,
			url: process.env.AMOY_RPC_URL || process.env.AMOY_ALCHEMY_KEY || "",
			accounts,
		},
		bsc_testnet: {
			chainId: 97,
			url:
				process.env.BSC_TESTNET_RPC_URL ||
				process.env.BSC_TESTNET_ALCHEMY_KEY ||
				"",
			accounts,
		},
		optimism_sepolia: {
			chainId: 11155420,
			url:
				process.env.OPTIMISM_SEPOLIA_RPC_URL ||
				process.env.OPTIMISM_SEPOLIA_ALCHEMY_KEY ||
				"",
			accounts,
		},
		arbitrum_sepolia: {
			chainId: 421614,
			url:
				process.env.ARBITRUM_SEPOLIA_RPC_URL ||
				process.env.ARBITRUM_SEPOLIA_ALCHEMY_KEY ||
				"",
			accounts,
		},
		base_sepolia: {
			chainId: 84532,
			url:
				process.env.BASE_SEPOLIA_RPC_URL ||
				process.env.BASE_SEPOLIA_ALCHEMY_KEY ||
				"",
			accounts,
		},
		blast_sepolia: {
			chainId: 168587773,
			url:
				process.env.BLAST_SEPOLIA_RPC_URL ||
				process.env.BLAST_SEPOLIA_ALCHEMY_KEY ||
				"",
			accounts,
		},
		linea_sepolia: {
			chainId: 59141,
			url:
				process.env.LINEA_SEPOLIA_RPC_URL ||
				process.env.LINEA_SEPOLIA_ALCHEMY_KEY ||
				"",
			accounts,
		},
		bera_bartio: {
			chainId: 80084,
			url:
				process.env.BERA_BARTIO_RPC_URL ||
				process.env.BERA_BARTIO_ALCHEMY_KEY ||
				"",
			accounts,
		},
		//TODO: ZKsyncの場合はデプロイ方式が異なるのでいつか修正
		zksync_sepolia: {
			chainId: 300,
			url:
				process.env.ZKSYNC_SEPOLIA_RPC_URL ||
				process.env.ZKSYNC_SEPOLIA_ALCHEMY_KEY ||
				"",
			accounts,
		},
	},
	etherscan: {
		// Etherscan V2 uses one Etherscan API key for all supported chains.
		// V2 non-supported networks (blast_sepolia, bera_bartio, zksync_sepolia)
		// remain in `networks` but are not configured for automatic verification.
		apiKey: process.env.ETHERSCAN_API_KEY || "",
		customChains: [
			{
				network: "amoy",
				chainId: 80002,
				urls: {
					apiURL: "https://api.etherscan.io/v2/api",
					browserURL: "https://amoy.polygonscan.com",
				},
			},
			{
				network: "bsc_testnet",
				chainId: 97,
				urls: {
					apiURL: "https://api.etherscan.io/v2/api",
					browserURL: "https://testnet.bscscan.com",
				},
			},
			{
				network: "optimism_sepolia",
				chainId: 11155420,
				urls: {
					apiURL: "https://api.etherscan.io/v2/api",
					browserURL: "https://sepolia-optimism.etherscan.io",
				},
			},
			{
				network: "arbitrum_sepolia",
				chainId: 421614,
				urls: {
					apiURL: "https://api.etherscan.io/v2/api",
					browserURL: "https://sepolia.arbiscan.io",
				},
			},
			{
				network: "base_sepolia",
				chainId: 84532,
				urls: {
					apiURL: "https://api.etherscan.io/v2/api",
					browserURL: "https://sepolia.basescan.org",
				},
			},
			{
				network: "linea_sepolia",
				chainId: 59141,
				urls: {
					apiURL: "https://api.etherscan.io/v2/api",
					browserURL: "https://sepolia.lineascan.build",
				},
			},
		],
	},
};

export default config;
