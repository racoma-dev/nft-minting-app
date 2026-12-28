/**
 * SBT の完売判定は burn で減る totalSupply ではなく、累計発行数から算出される
 * コントラクトの remainingTotalSupply()（maxSupply - _totalMinted）に合わせる。
 */
export function isSbtSoldOut(remainingTotalSupply: number | null): boolean {
	return remainingTotalSupply !== null && remainingTotalSupply <= 0;
}
