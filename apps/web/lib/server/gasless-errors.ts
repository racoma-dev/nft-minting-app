export class GaslessApiError extends Error {
	constructor(
		public readonly status: number,
		public readonly publicMessage: string,
	) {
		super(publicMessage);
		this.name = "GaslessApiError";
	}
}

export function isGaslessApiError(error: unknown): error is GaslessApiError {
	return error instanceof GaslessApiError;
}

export const gaslessErrors = {
	disabled: () => new GaslessApiError(503, "Gasless mint is disabled"),
	relayerConfig: () => new GaslessApiError(503, "Relayer is not configured"),
	relayerUnauthorized: () => new GaslessApiError(503, "Mint is unavailable"),
	invalidRequest: () => new GaslessApiError(400, "Invalid request"),
	payloadTooLarge: () => new GaslessApiError(413, "Payload too large"),
	unsupportedNetwork: () => new GaslessApiError(400, "Unsupported network"),
	invalidSignature: () => new GaslessApiError(400, "Invalid signature"),
	expired: () => new GaslessApiError(400, "Mint request expired"),
	conflict: () => new GaslessApiError(409, "Mint request conflict"),
	unavailable: () => new GaslessApiError(400, "Mint is unavailable"),
	simulationFailed: () => new GaslessApiError(400, "Mint simulation failed"),
	relayerUnavailable: () =>
		new GaslessApiError(502, "Relayer service unavailable"),
	relayerTimeout: () => new GaslessApiError(504, "Relayer service timeout"),
	transactionFailed: () =>
		new GaslessApiError(502, "Mint transaction failed"),
	internal: () => new GaslessApiError(500, "Internal server error"),
};

export type GaslessErrorFactory = keyof typeof gaslessErrors;
