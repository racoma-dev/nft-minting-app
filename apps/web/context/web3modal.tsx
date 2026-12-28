"use client";

import { networkConfig } from "@/config/network-config";
import { getURL } from "@/lib/utils";
import { EthersAdapter } from "@reown/appkit-adapter-ethers";
import {
	type AppKitNetwork,
	arbitrumSepolia,
	baseSepolia,
	lineaSepolia,
	optimismSepolia,
	polygonAmoy,
	sepolia,
} from "@reown/appkit/networks";
import {
	createAppKit,
	useAppKit,
	useAppKitAccount,
	useAppKitNetwork,
	useAppKitProvider,
	useAppKitTheme,
} from "@reown/appkit/react";
import type { Eip1193Provider } from "ethers";
import { type ReactNode, createContext, useCallback, useContext, useMemo } from "react";

export const projectId = process.env.NEXT_PUBLIC_PROJECT_ID;
export const isWalletConfigured = Boolean(projectId);

const appKitNetworkMap: Record<string, AppKitNetwork> = {
	"11155111": sepolia,
	"80002": polygonAmoy,
	"11155420": optimismSepolia,
	"421614": arbitrumSepolia,
	"84532": baseSepolia,
	"59141": lineaSepolia,
};

const appKitNetworks = networkConfig
	.map((network) => appKitNetworkMap[network.networkId])
	.filter((network): network is AppKitNetwork => Boolean(network));

if (appKitNetworks.length === 0) {
	throw new Error("No supported networks configured for AppKit");
}

const networks = appKitNetworks as [AppKitNetwork, ...AppKitNetwork[]];

const customRpcUrls = Object.fromEntries(
	networkConfig.map((network) => [
		`eip155:${network.networkId}`,
		[{ url: network.rpcUrl }],
	]),
) as Record<`eip155:${number}`, { url: string }[]>;

const metadata = {
	name: "NFT Minting App",
	description: "NFT Minting App",
	url: getURL(),
	icons: [`${getURL()}/image/logo.svg`],
};

if (projectId) {
	createAppKit({
		adapters: [new EthersAdapter()],
		networks,
		defaultNetwork: networks[0],
		projectId,
		metadata,
		customRpcUrls,
		features: {
			analytics: true,
		},
	});
}

interface Web3WalletContextValue {
	isAvailable: boolean;
	address?: string;
	isConnected: boolean;
	walletProvider?: Eip1193Provider;
	open: () => Promise<void>;
	switchNetwork: (networkId: number | string) => Promise<void>;
	setThemeMode: (mode: "light" | "dark") => void;
}

const unavailableMessage =
	"Wallet connection is unavailable because NEXT_PUBLIC_PROJECT_ID is not configured.";

const disabledContext: Web3WalletContextValue = {
	isAvailable: false,
	isConnected: false,
	open: async () => {
		console.warn(unavailableMessage);
	},
	switchNetwork: async () => {
		throw new Error(unavailableMessage);
	},
	setThemeMode: () => {},
};

const Web3WalletContext =
	createContext<Web3WalletContextValue>(disabledContext);

function AppKitWalletBridge({ children }: { children: ReactNode }) {
	const { open } = useAppKit();
	const { address, isConnected } = useAppKitAccount({ namespace: "eip155" });
	const { walletProvider } = useAppKitProvider<Eip1193Provider | undefined>(
		"eip155",
	);
	const { switchNetwork: appKitSwitchNetwork } = useAppKitNetwork();
	const { setThemeMode } = useAppKitTheme();

	const openModal = useCallback(async () => {
		await open({ view: "Connect" });
	}, [open]);

	const switchNetwork = useCallback(
		async (networkId: number | string) => {
			const network = appKitNetworkMap[String(networkId)];
			if (!network) {
				throw new Error(`Unsupported network: ${networkId}`);
			}
			await appKitSwitchNetwork(network);
		},
		[appKitSwitchNetwork],
	);

	const value = useMemo<Web3WalletContextValue>(
		() => ({
			isAvailable: true,
			address,
			isConnected,
			walletProvider,
			open: openModal,
			switchNetwork,
			setThemeMode: (mode) => setThemeMode(mode),
		}),
		[
			address,
			isConnected,
			walletProvider,
			openModal,
			switchNetwork,
			setThemeMode,
		],
	);

	return (
		<Web3WalletContext.Provider value={value}>
			{children}
		</Web3WalletContext.Provider>
	);
}

export function Web3Modal({ children }: { children: ReactNode }) {
	if (!projectId) {
		return (
			<Web3WalletContext.Provider value={disabledContext}>
				{children}
			</Web3WalletContext.Provider>
		);
	}

	return <AppKitWalletBridge>{children}</AppKitWalletBridge>;
}

export function useWalletAvailable() {
	return useContext(Web3WalletContext).isAvailable;
}

export function useWeb3Modal() {
	const { open } = useContext(Web3WalletContext);
	return { open };
}

export function useWeb3ModalAccount() {
	const { address, isConnected } = useContext(Web3WalletContext);
	return { address, isConnected };
}

export function useWeb3ModalProvider() {
	const { walletProvider } = useContext(Web3WalletContext);
	return { walletProvider };
}

export function useSwitchNetwork() {
	const { switchNetwork } = useContext(Web3WalletContext);
	return { switchNetwork };
}

export function useWeb3ModalTheme() {
	const { setThemeMode } = useContext(Web3WalletContext);
	return { setThemeMode };
}
