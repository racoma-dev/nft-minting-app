import { NextResponse } from "next/server";
import { isGaslessMintEnabled } from "./gasless-config";
import { gaslessErrors, isGaslessApiError } from "./gasless-errors";
import { isRelayerConfigured } from "./relayer-wallet";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export function jsonResponse(
	body: unknown,
	status = 200,
): NextResponse {
	return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export function handleGaslessRouteError(error: unknown): NextResponse {
	if (isGaslessApiError(error)) {
		return jsonResponse(
			{ error: error.publicMessage, message: error.publicMessage },
			error.status,
		);
	}

	// Do not log exception details, request input, signatures, or RPC URLs.
	return jsonResponse(
		{ error: "Internal server error", message: "Internal server error" },
		500,
	);
}

export function assertGaslessRequestAllowed(): void {
	if (!isGaslessMintEnabled()) {
		throw gaslessErrors.disabled();
	}
	if (!isRelayerConfigured()) {
		throw gaslessErrors.relayerConfig();
	}
}
