import { getGaslessNetwork } from "@/lib/server/gasless-config";
import { gaslessErrors } from "@/lib/server/gasless-errors";
import {
	assertGaslessRequestAllowed,
	handleGaslessRouteError,
	jsonResponse,
} from "@/lib/server/gasless-route";
import {
	parseMintRequest,
	readJsonBody,
} from "@/lib/server/gasless-validation";
import { verifyAndMint } from "@/lib/server/signature-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
	try {
		assertGaslessRequestAllowed();

		const body = await readJsonBody(request);
		const input = parseMintRequest(body);
		if (!getGaslessNetwork(input.chainId)) {
			throw gaslessErrors.unsupportedNetwork();
		}

		const result = await verifyAndMint(
			input.address,
			input.quantity,
			input.nonce,
			input.expiry,
			input.signature,
			input.chainId,
		);

		if ("status" in result) {
			return jsonResponse(
				{
					transactionHash: result.transactionHash,
					blockNumber: null,
					status: result.status,
				},
				202,
			);
		}

		return jsonResponse({
			transactionHash: result.transactionHash,
			blockNumber: result.blockNumber,
		});
	} catch (error) {
		return handleGaslessRouteError(error);
	}
}
