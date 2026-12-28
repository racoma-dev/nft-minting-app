import { getGaslessNetwork } from "@/lib/server/gasless-config";
import { gaslessErrors } from "@/lib/server/gasless-errors";
import {
	assertGaslessRequestAllowed,
	handleGaslessRouteError,
	jsonResponse,
} from "@/lib/server/gasless-route";
import {
	parseGetMintParamsRequest,
	readJsonBody,
} from "@/lib/server/gasless-validation";
import { getMintParams } from "@/lib/server/signature-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
	try {
		assertGaslessRequestAllowed();

		const body = await readJsonBody(request);
		const input = parseGetMintParamsRequest(body);
		if (!getGaslessNetwork(input.chainId)) {
			throw gaslessErrors.unsupportedNetwork();
		}

		const mintParams = await getMintParams(
			input.address,
			input.quantity,
			input.chainId,
		);

		return jsonResponse({
			...mintParams,
			nonce: mintParams.nonce.toString(),
		});
	} catch (error) {
		return handleGaslessRouteError(error);
	}
}
