# NFT Minting App Web

Next.js App Router のフロントエンドと、gasless mint 用の API Route Handlers を含むワークスペースです。

## 技術構成

- Next.js `16.5.3`（App Router。開発は Turbopack、本番ビルドは OpenNext 互換のため Webpack）
- React `19.3.1`
- Reown AppKit `2.0.0` + `@reown/appkit-adapter-ethers`（ウォレット接続）
- Cloudflare OpenNext `@opennextjs/cloudflare` `1.21.2` + Wrangler `^4.160.1`
- Node.js 24（`engines` は `>=24 <25`）
- npm（`package-lock.json` で固定。旧 `bun.lockb` は廃止）

## セットアップ

```bash
cd apps/web
npm ci
```

初回のみ、`npm ci` の代わりに `npm install` でも構いません。Node.js 24 と npm を使用してください。

## 環境変数

`apps/web/.env.example` を参考に、ローカルでは `apps/web/.env.local` を作成します。
`.env.local` や `.dev.vars` はコミットしません。実値をチャット・ログ・ドキュメントへ貼り付けないでください。

| 変数名 | 区分 | 設定タイミング | 説明 |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | 公開（ブラウザに埋め込み） | `next build` 時 | サイトの公開オリジン。metadata とウォレット metadata の URL に使用。未設定時は `http://localhost:PORT`。ドメインはハードコードしません。 |
| `NEXT_PUBLIC_PROJECT_ID` | 公開（ブラウザに埋め込み） | `next build` 時 | Reown / WalletConnect の Project ID。未設定でもページは閲覧可能で、ウォレット接続 UI は明示的に「Wallet Unavailable」となり無効化されます。設定時に AppKit の接続導線が有効になります。 |
| `RELAYER_PRIVATE_KEY` | サーバー専用の秘密情報 | Workers の実行時 secret | gasless mint のリレイヤー秘密鍵。**変数名のみ**をドキュメントで扱い、値は Cloudflare の secret として投入します。`NEXT_PUBLIC_` を付けないでください。ローカル確認時も使い捨ての開発用キーのみを使用し、実鍵をファイルへ書かないでください。 |
| `GASLESS_MINT_ENABLED` | サーバー専用の実行時設定 | Workers の実行時変数 / secret | gasless mint API の有効化スイッチ。**既定は無効**（未設定または `false`）で、明示的に `true` を設定した場合のみ有効になります。無効時は gasless API が 503 を返します。匿名公開では既定の無効を維持し、限定検証時のみ Cloudflare Access 等で両 API を保護したうえで運用者が有効化します。詳細は [Cloudflare Workers Runbook](../../docs/cloudflare-workers-runbook.md) を参照してください。 |

補足:

- Next.js の `NEXT_PUBLIC_*` はビルド時にバンドルへ埋め込まれます。Workers Builds ではビルド用環境変数（Build variables）に設定してください。実行時に変更しても反映されません。
- `RELAYER_PRIVATE_KEY` と `GASLESS_MINT_ENABLED` は Workers の実行時環境（secret / variables）で管理してください。
- 詳細な Cloudflare 公開手順は [Cloudflare Workers Runbook](../../docs/cloudflare-workers-runbook.md) を参照してください。

## 通常の開発コマンド

```bash
cd apps/web

npm run dev         # ローカル開発サーバー（http://localhost:3000）
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest
npm run build       # next build --webpack（本番ビルド確認）
npm run start       # next start（build 後）
```

### ローカル動作確認（秘密情報なし）

`NEXT_PUBLIC_PROJECT_ID` と `RELAYER_PRIVATE_KEY` が未設定でも、以下は秘密情報なしで起動・閲覧できます。

```bash
cd apps/web
npm run dev
```

別シェルから HTTP で確認します（ポートは Next.js が表示した番号に合わせてください）。

```bash
curl -i http://localhost:3000/
curl -i http://localhost:3000/mint
curl -i http://localhost:3000/mint/sepolia
curl -i http://localhost:3000/sbt-mint
curl -i http://localhost:3000/sbt-mint/sepolia
curl -i http://localhost:3000/gasless-mint
curl -i http://localhost:3000/gasless-mint/sepolia
```

- 旧 Blast Sepolia / BSC Testnet のルート（例: `/mint/blast-sepolia`, `/mint/bsc-testnet`）は 404 になります。
- `GASLESS_MINT_ENABLED` が無効な状態で `POST /api/get-mint-params` または `POST /api/mint` を呼ぶと 503 になります。匿名公開ではこの既定（無効）を維持します。
- gasless API の有効化・限定検証手順は Runbook の「Gasless 限定検証・有効化」を参照してください。
- Wallet 未設定時はヘッダーに「Wallet Unavailable」が表示され、Mint ボタンも「Wallet Unavailable」で無効になります。

## アクティブネットワーク

Web UI・直接 URL・ウォレット用チェーンには、RPC 接続とデプロイ済み bytecode を確認済みの次の 6 ネットワークのみを表示します。

- Sepolia (`11155111`) — RPC: `https://ethereum-sepolia-rpc.publicnode.com`
- Amoy (`80002`) — RPC: `https://polygon-amoy-bor-rpc.publicnode.com`
- Optimism Sepolia (`11155420`)
- Arbitrum Sepolia (`421614`)
- Base Sepolia (`84532`)
- Linea Sepolia (`59141`)

Blast Sepolia と BSC Testnet はアクティブ一覧・直接 URL・ウォレットチェーンから除外しています。ABI と履歴アドレスは `config/abi-map.ts`、`config/network-config.ts` の `deprecatedNetworkConfig`、`contract/ignition/deployments/` に保持しています。

## Cloudflare Workers（OpenNext）

Cloudflare 公式の OpenNext 構成（`wrangler.jsonc` + `open-next.config.ts`）を使用します。
既存 Next.js の動作を維持するため、OpenNext を採用しています。

```bash
cd apps/web

npm run workers:build     # opennextjs-cloudflare build（.open-next を生成）
npm run workers:preview   # build 後、ローカル Workers ランタイムで preview
npm run workers:deploy    # build 後、Cloudflare へ deploy（実行は公開作業時のみ）
npm run workers:upload    # build 後、version として upload
npm run cf-typegen        # Cloudflare bindings 用の型を生成
```

- `next.config.mjs` は通常の `next dev` / `next build` のために `@opennextjs/cloudflare` を要求しません。そのため `@opennextjs/cloudflare` は `devDependencies` にあります（通常の `next dev` は devDependencies が必要ない場合は不要）。
- 本番ビルド（`npm run build`）は `next build --webpack` を使用します。`apps/web` の外にある `contract/ignition/deployments` の ABI / アドレス JSON を参照したまま OpenNext の standalone 出力とルート検出を両立するためです。`next dev` は Turbopack を使用し、`next.config.mjs` はフェーズに応じて `outputFileTracingRoot` / `turbopack.root` を切り替えます。
- 画像は既存の静的アセットのみのため `images.unoptimized: true` としています。
- フォントは `@fontsource-variable/inter` を同梱し、ビルド時に外部へ取得しません。
- Wrangler の `compatibility_date` はローカル preview の workerd（`1.20261217.1`）に合わせて `2026-12-17`、`nodejs_compat` と `global_fetch_strictly_public` を有効にしています。
- `workers:preview` は秘密情報なしで起動できます。既定では `http://localhost:8787` で待ち受けるので、`curl -i http://localhost:8787/` などで応答を確認してください。`wrangler deploy` / `opennextjs-cloudflare deploy` / `upload` は明示的な公開作業時以外実行しないでください。
- `.env.example` 以外の `.env*` と `.dev.vars*` は `.gitignore` で除外しています。Next.js の自動生成 `AGENTS.md` は `agentRules: false`、アップグレード通知は `experimental.agentUpgrade: false` で無効化しています。

## 既知の残余事項

- `npm audit --omit=dev` は Reown AppKit / WalletConnect / x402 の推移依存である Zod v3（`<4.6.6`、GHSA-mrhx-c7xc-m3w5）を 1 件（複数親へ集計）報告します。Zod v3 → v4 の強制上書きは互換性を壊すため行っていません。`es-toolkit` / `semver`（7.x）/ `terser`（5.x）は同一メジャーの安全なパッチへ `overrides` 済みです。詳細は Runbook を参照してください。
- ESLint は Next 16.5.3 の `eslint-config-next` と同梱プラグインの peer 範囲に合わせて 9.39.5 を使用しています（npm の非推奨通知は残りますが、Lint は動作します）。
