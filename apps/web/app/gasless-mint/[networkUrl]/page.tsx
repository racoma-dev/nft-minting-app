import { networkConfig } from "@/config/network-config";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import MintNetworkContent from "./components/mint-network-content";

interface Params {
	params: Promise<{
		networkUrl: string;
	}>;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
	const { networkUrl } = await params;
	const network = networkConfig.find((net) => net.networkUrl === networkUrl);

	const networkName = network ? network.networkName : "Unknown network";

	return {
		title: `Gasless Mint on ${networkName}`,
		description: `ガス代なしで${networkName}のERC721 NFTをミントできます`,
	};
}

export default async function Page({ params }: Params) {
	const { networkUrl } = await params;
	const network = networkConfig.find((net) => net.networkUrl === networkUrl);

	if (!network) {
		notFound();
	}

	return <MintNetworkContent networkUrl={networkUrl} />;
}
