import {
	gaslessERC721AbiMap,
	soulboundERC721AbiMap,
	standardERC721AbiMap,
} from "@/config/abi-map";
import { deprecatedNetworkConfig, networkConfig } from "@/config/network-config";
import { describe, expect, it } from "vitest";

const undeployedNetworkIds = new Set(["97"]);
const deprecatedNetworkIds = new Set(["97", "168587773"]);

const abiMaps = {
	standard: standardERC721AbiMap,
	gasless: gaslessERC721AbiMap,
	soulbound: soulboundERC721AbiMap,
};

function expectAddress(value: string, label: string) {
	expect(value, `${label} should be a deployed contract address`).toMatch(
		/^0x[a-fA-F0-9]{40}$/,
	);
}

function expectAbiArtifact(value: unknown, label: string) {
	expect(value, `${label} should be an imported artifact object`).toEqual(
		expect.objectContaining({
			abi: expect.any(Array),
		}),
	);
}

describe("network config と ABI map の整合性", () => {
	it("networkConfig の networkId は重複しない", () => {
		const networkIds = networkConfig.map((network) => network.networkId);

		expect(new Set(networkIds).size).toBe(networkIds.length);
	});

	it("アクティブネットワークにBlastとBSCを含めない", () => {
		const activeNetworkIds = new Set(
			networkConfig.map((network) => network.networkId),
		);

		for (const deprecatedId of deprecatedNetworkIds) {
			expect(activeNetworkIds.has(deprecatedId)).toBe(false);
		}
		expect(networkConfig.map((network) => network.networkId)).toEqual([
			"11155111",
			"80002",
			"11155420",
			"421614",
			"84532",
			"59141",
		]);
	});

	it("BlastとBSCの履歴設定とABIは保存される", () => {
		const deprecatedIds = new Set(
			deprecatedNetworkConfig.map((network) => network.networkId),
		);

		expect(deprecatedIds).toEqual(deprecatedNetworkIds);
		for (const network of deprecatedNetworkConfig) {
			if (network.networkId === "97") {
				expect(network.mintCollectionAddress).toBe("");
				expect(network.gaslessMintCollectionAddress).toBe("");
				expect(network.soulboundCollectionAddress).toBe("");
				continue;
			}
			expectAddress(
				network.mintCollectionAddress,
				`${network.networkName} historical standard address`,
			);
			expectAddress(
				network.gaslessMintCollectionAddress,
				`${network.networkName} historical gasless address`,
			);
			expectAddress(
				network.soulboundCollectionAddress,
				`${network.networkName} historical soulbound address`,
			);
			expectAbiArtifact(
				standardERC721AbiMap[network.networkId],
				`${network.networkName} historical standard ABI`,
			);
			expectAbiArtifact(
				gaslessERC721AbiMap[network.networkId],
				`${network.networkName} historical gasless ABI`,
			);
			expectAbiArtifact(
				soulboundERC721AbiMap[network.networkId],
				`${network.networkName} historical soulbound ABI`,
			);
		}
	});

	it("未デプロイネットワークは空アドレスと空ABI mapを明示的に持つ", () => {
		for (const network of deprecatedNetworkConfig.filter((entry) =>
			undeployedNetworkIds.has(entry.networkId),
		)) {
			expect(network.mintCollectionAddress).toBe("");
			expect(network.gaslessMintCollectionAddress).toBe("");
			expect(network.soulboundCollectionAddress).toBe("");
			expect(standardERC721AbiMap[network.networkId]).toBe("");
			expect(gaslessERC721AbiMap[network.networkId]).toBe("");
			expect(soulboundERC721AbiMap[network.networkId]).toBe("");
		}
	});

	it("デプロイ済みネットワークは各collection addressとABI artifactを持つ", () => {
		for (const network of [
			...networkConfig,
			...deprecatedNetworkConfig.filter(
				(entry) => !undeployedNetworkIds.has(entry.networkId),
			),
		]) {
			expectAddress(
				network.mintCollectionAddress,
				`${network.networkName} standard address`,
			);
			expectAddress(
				network.gaslessMintCollectionAddress,
				`${network.networkName} gasless address`,
			);
			expectAddress(
				network.soulboundCollectionAddress,
				`${network.networkName} soulbound address`,
			);

			expectAbiArtifact(
				standardERC721AbiMap[network.networkId],
				`${network.networkName} standard ABI`,
			);
			expectAbiArtifact(
				gaslessERC721AbiMap[network.networkId],
				`${network.networkName} gasless ABI`,
			);
			expectAbiArtifact(
				soulboundERC721AbiMap[network.networkId],
				`${network.networkName} soulbound ABI`,
			);
		}
	});

	it("ABI mapのnetworkIdはアクティブと履歴ネットワークの和集合と一致する", () => {
		const configuredNetworkIds = new Set([
			...networkConfig.map((network) => network.networkId),
			...deprecatedNetworkConfig.map((network) => network.networkId),
		]);

		for (const [mapName, abiMap] of Object.entries(abiMaps)) {
			expect(
				Object.keys(abiMap).sort(),
				`${mapName} ABI map should include active and historical networkIds`,
			).toEqual([...configuredNetworkIds].sort());
		}
	});
});
