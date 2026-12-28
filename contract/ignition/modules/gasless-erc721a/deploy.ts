import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export const GASLESS_ERC721A_PARAMS = {
	CONTRACT_NAME: "Gasless ERC721A", // コントラクトの名前
	CONTRACT_SYMBOL: "GLERC721A", // コントラクトのシンボル
	INITIAL_BASE_URI: "", // 初期基本URI
	MAX_SUPPLY: 30, // 発行上限
	MAX_MINT_PER_ADDRESS: 3, // アドレスごとの発行上限
};

const GaslessERC721AModule = buildModule("GaslessERC721AModule", (m) => {
	const initialRelayer = m.getParameter<string>("initialRelayer");
	const {
		CONTRACT_NAME,
		CONTRACT_SYMBOL,
		INITIAL_BASE_URI,
		MAX_SUPPLY,
		MAX_MINT_PER_ADDRESS,
	} = GASLESS_ERC721A_PARAMS;

	const GaslessERC721A = m.contract("GaslessERC721A", [
		CONTRACT_NAME,
		CONTRACT_SYMBOL,
		INITIAL_BASE_URI,
		MAX_SUPPLY,
		MAX_MINT_PER_ADDRESS,
		initialRelayer,
	]);

	return { GaslessERC721A };
});

export default GaslessERC721AModule;
