export const GASLESS_UNAVAILABLE_MESSAGE = "Gasless minting is currently unavailable.";

const unavailableApiMessages = new Set([
	"Gasless mint is disabled",
	"Relayer is not configured",
	"Mint is unavailable",
]);

/**
 * 送信後の障害応答では、取引の結果を確認できない場合があります。
 * API が返す既知の利用不可応答だけは、取引を送信していないと判断できます。
 */
export function isUncertainMintResultStatus(status: number, body?: unknown): boolean {
	if (
		status === 503 &&
		body &&
		typeof body === "object" &&
		"error" in body &&
		"message" in body &&
		typeof body.error === "string" &&
		body.message === body.error &&
		unavailableApiMessages.has(body.error)
	) {
		return false;
	}
	return status === 408 || status >= 500;
}
