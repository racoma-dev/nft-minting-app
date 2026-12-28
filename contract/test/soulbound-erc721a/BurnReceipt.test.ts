import type { SignerWithAddress } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { Soulbound_ERC721A_PARAMS } from "../../ignition/modules/soulbound-erc721a/deploy";
import { hasExpectedBurnEvent } from "../../scripts/soulbound-erc721a/receipt";
import type { SoulboundERC721A } from "../../typechain-types";

describe("SoulboundERC721A burn receipt validation", () => {
	let contract: SoulboundERC721A;
	let tokenOwner: SignerWithAddress;
	let other: SignerWithAddress;

	beforeEach(async () => {
		[, tokenOwner, other] = await ethers.getSigners();
		const {
			CONTRACT_NAME,
			CONTRACT_SYMBOL,
			INITIAL_BASE_URI,
			MAX_SUPPLY,
			MAX_MINT_PER_ADDRESS,
		} = Soulbound_ERC721A_PARAMS;
		const factory = await ethers.getContractFactory("SoulboundERC721A");
		contract = await factory.deploy(
			CONTRACT_NAME,
			CONTRACT_SYMBOL,
			INITIAL_BASE_URI,
			MAX_SUPPLY,
			MAX_MINT_PER_ADDRESS,
		);
	});

	function encodeBurnedLog(tokenOwnerAddress: string, tokenId: bigint) {
		const encoded = contract.interface.encodeEventLog(
			contract.interface.getEvent("Burned"),
			[tokenOwnerAddress, tokenId],
		);
		return {
			address: "",
			topics: encoded.topics,
			data: encoded.data,
		};
	}

	it("accepts the Burned event from the target contract for the target token", async () => {
		const contractAddress = await contract.getAddress();
		const tokenId = 1n;
		const encoded = encodeBurnedLog(tokenOwner.address, tokenId);
		const log = { ...encoded, address: contractAddress };

		expect(
			hasExpectedBurnEvent(
				contract.interface,
				contractAddress,
				tokenOwner.address,
				tokenId,
				[log],
			),
		).to.equal(true);
	});

	it("rejects Burned events from another contract, owner, or token ID", async () => {
		const contractAddress = await contract.getAddress();
		const tokenId = 1n;
		const encoded = encodeBurnedLog(tokenOwner.address, tokenId);

		expect(
			hasExpectedBurnEvent(
				contract.interface,
				contractAddress,
				tokenOwner.address,
				tokenId,
				[{ ...encoded, address: other.address }],
			),
		).to.equal(false);

		expect(
			hasExpectedBurnEvent(
				contract.interface,
				contractAddress,
				other.address,
				tokenId,
				[{ ...encoded, address: contractAddress }],
			),
		).to.equal(false);

		expect(
			hasExpectedBurnEvent(
				contract.interface,
				contractAddress,
				tokenOwner.address,
				tokenId + 1n,
				[{ ...encoded, address: contractAddress }],
			),
		).to.equal(false);
	});

	it("rejects unrelated events and malformed logs", async () => {
		const contractAddress = await contract.getAddress();
		const tokenId = 1n;
		const transferEncoded = contract.interface.encodeEventLog(
			contract.interface.getEvent("Transfer"),
			[tokenOwner.address, other.address, tokenId],
		);

		expect(
			hasExpectedBurnEvent(
				contract.interface,
				contractAddress,
				tokenOwner.address,
				tokenId,
				[
					{
						address: contractAddress,
						topics: transferEncoded.topics,
						data: transferEncoded.data,
					},
				],
			),
		).to.equal(false);

		expect(
			hasExpectedBurnEvent(
				contract.interface,
				contractAddress,
				tokenOwner.address,
				tokenId,
				[{ address: contractAddress, topics: [], data: "0x" }],
			),
		).to.equal(false);
	});
});
