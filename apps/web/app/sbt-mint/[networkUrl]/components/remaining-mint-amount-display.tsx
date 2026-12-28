"use client";

import { Loader2 } from "lucide-react";

interface RemainingMintAmountDisplayProps {
	remainingMintAmount: number | null;
	remainingTotalSupply: number | null;
}

export default function RemainingMintAmountDisplay({
	remainingMintAmount,
	remainingTotalSupply,
}: RemainingMintAmountDisplayProps) {
	return (
		<>
			{remainingTotalSupply !== null ? (
				<p>{`Remaining Supply: ${remainingTotalSupply}`}</p>
			) : (
				<div className="flex items-center">
					<Loader2 className="mr-2 h-4 w-4 animate-spin" />
					<p>Loading remaining supply...</p>
				</div>
			)}
			{remainingMintAmount !== null && (
				<p>{`Remaining Mint Amount: ${remainingMintAmount}`}</p>
			)}
		</>
	);
}
