import type { SignerWithAddress } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { GASLESS_ERC721A_PARAMS } from "../../ignition/modules/gasless-erc721a/deploy";
import { buildGaslessMintMessageHash } from "../../scripts/gasless-erc721a/signature";
import type { GaslessERC721A } from "../../typechain-types";

describe("GaslessERC721A CLI signature compatibility", () => {
	let contract: GaslessERC721A;
	let relayer: SignerWithAddress;
	let signer: SignerWithAddress;

	beforeEach(async () => {
		[, relayer, signer] = await ethers.getSigners();

		const {
			CONTRACT_NAME,
			CONTRACT_SYMBOL,
			INITIAL_BASE_URI,
			MAX_SUPPLY,
			MAX_MINT_PER_ADDRESS,
		} = GASLESS_ERC721A_PARAMS;

		const GaslessERC721AFactory =
			await ethers.getContractFactory("GaslessERC721A");
		contract = await GaslessERC721AFactory.deploy(
			CONTRACT_NAME,
			CONTRACT_SYMBOL,
			INITIAL_BASE_URI,
			MAX_SUPPLY,
			MAX_MINT_PER_ADDRESS,
			relayer.address,
		);
	});

	it("attaches and reads a nonce using the relayer as explicit runner", async () => {
		const factory = await ethers.getContractFactory(
			"GaslessERC721A",
			relayer,
		);
		const attachedContract = factory.attach(
			await contract.getAddress(),
		) as GaslessERC721A;

		expect(await attachedContract.nonces(signer.address)).to.equal(0n);
	});

	it("accepts a CLI helper signature that includes the relayer address", async () => {
		const quantity = 2n;
		const nonce = await contract.nonces(signer.address);
		const latestBlock = await ethers.provider.getBlock("latest");
		if (!latestBlock) {
			throw new Error("Latest block is unavailable");
		}
		const expiry = BigInt(latestBlock.timestamp + 3600);
		const contractAddress = await contract.getAddress();

		const messageHash = buildGaslessMintMessageHash({
			relayer: relayer.address,
			signer: signer.address,
			quantity,
			nonce,
			expiry,
			contractAddress,
		});
		const signature = await signer.signMessage(ethers.getBytes(messageHash));

		expect(
			await contract.verifySignature(
				relayer.address,
				signer.address,
				quantity,
				nonce,
				expiry,
				signature,
			),
		).to.equal(true);

		await expect(
			contract
				.connect(relayer)
				.gaslessMint(
					signer.address,
					quantity,
					nonce,
					expiry,
					signature,
				),
		)
			.to.emit(contract, "Minted")
			.withArgs(signer.address, quantity);
		expect(await contract.ownerOf(1)).to.equal(signer.address);
	});

	it("rejects a legacy CLI signature that omits the relayer address", async () => {
		const quantity = 1n;
		const nonce = await contract.nonces(signer.address);
		const signerEthBalanceBefore = await ethers.provider.getBalance(
			signer.address,
		);
		const signerTokenBalanceBefore = await contract.balanceOf(signer.address);
		const signerNonceBefore = await contract.nonces(signer.address);
		const latestBlock = await ethers.provider.getBlock("latest");
		if (!latestBlock) {
			throw new Error("Latest block is unavailable");
		}
		const expiry = BigInt(latestBlock.timestamp + 3600);
		const contractAddress = await contract.getAddress();

		const legacyHash = ethers.solidityPackedKeccak256(
			["address", "uint256", "uint256", "uint256", "address"],
			[signer.address, quantity, nonce, expiry, contractAddress],
		);
		const legacySignature = await signer.signMessage(
			ethers.getBytes(legacyHash),
		);

		expect(
			await contract.verifySignature(
				relayer.address,
				signer.address,
				quantity,
				nonce,
				expiry,
				legacySignature,
			),
		).to.equal(false);

		await expect(
			contract
				.connect(relayer)
				.gaslessMint(
					signer.address,
					quantity,
					nonce,
					expiry,
					legacySignature,
				),
		).to.be.revertedWith("Invalid signature");

		expect(await contract.balanceOf(signer.address)).to.equal(
			signerTokenBalanceBefore,
		);
		expect(await contract.nonces(signer.address)).to.equal(signerNonceBefore);
		expect(await ethers.provider.getBalance(signer.address)).to.equal(
			signerEthBalanceBefore,
		);
	});
});
