# Cloudflare Workers 公開 Runbook（OpenNext）

最終更新: 2026-12-26

対象: `apps/web`（Next.js App Router + OpenNext Cloudflare Adapter）

## 1. 方針

- Cloudflare 公式の OpenNext パスを採用する: <https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/>
- 既存 Next.js（App Router / Route Handlers / standalone）の動作を保ったまま Cloudflare Workers へ載せるため、公式ガイドに沿った OpenNext 構成を採用する。
- 構成ファイルは `apps/web/wrangler.jsonc` と `apps/web/open-next.config.ts`。
- Next.js `16.5.3` / React `19.3.1` / `@opennextjs/cloudflare` `1.21.2` / Wrangler `^4.160.1` / Node.js 24 / npm lockfile で統一する。
- 開発（`next dev`）は Turbopack、本番ビルド（`npm run build` / `workers:build`）は `next build --webpack` を使う。`apps/web` 外の `contract/ignition/deployments` JSON を維持しつつ、OpenNext が期待する standalone 構成（`outputFileTracingRoot` は `apps/web`）と両立させるため。`next.config.mjs` はフェーズで設定を切り替える。
- 秘密情報はリポジトリ・ドキュメント・チャット・ビルドログへ書かない。本 Runbook では変数名のみを扱う。

## 2. 環境変数と secret の分離

### 2.1 Next.js ビルド時に必要な公開変数（Build variables）

`NEXT_PUBLIC_*` は `next build` 時にクライアントバンドルへ埋め込まれるため、Cloudflare Workers Builds の **Build variables and secrets** に設定する。ビルド後に Workers の runtime variables だけ変更しても反映されない。

| 変数名 | 必須 | 用途 |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | 本番では設定推奨 | metadata の `metadataBase`、AppKit の metadata URL / icon URL。未設定時は `http://localhost:3000` 相当になる。ドメインをコードへハードコードしない。 |
| `NEXT_PUBLIC_PROJECT_ID` | 任意 | Reown / WalletConnect Project ID。未設定でもページ閲覧は可能で、ウォレット接続は「Wallet Unavailable」として明示的に無効化される。設定時に AppKit の接続導線が有効になる。 |

### 2.2 Workers 実行時の変数・secret（Runtime variables / secrets）

| 変数名 | 種別 | 初期値 | 扱い |
| --- | --- | --- | --- |
| `RELAYER_PRIVATE_KEY` | Secret | 未設定 | gasless mint 用リレイヤーウォレットの秘密鍵。**変数名のみ**を管理し、値は Cloudflare の secret（またはローカルの安全な secret 管理）に投入する。`NEXT_PUBLIC_` を付けない。リポジトリ・`.env.example`・ドキュメントへ実値を書かない。ローテーション時は新キーを投入してから旧キーを失効させる。 |
| `GASLESS_MINT_ENABLED` | 実行時変数 / secret | 無効（未設定または `false`） | gasless mint API の有効化スイッチ。明示的に `true` を設定した場合のみ有効。既定では無効で、無効時は gasless API が 503 を返す。**匿名公開では有効化しない**。限定検証時のみ §4.4 の保護を実施して設定する。 |

> 重要: `RELAYER_PRIVATE_KEY` の実値は取得・表示・保存・送信しない。投入は Cloudflare Dashboard または権限を持つ運用者が secret コマンドで行う。この Runbook の作業では `wrangler deploy` / `upload` を実行しない。

## 3. ローカル確認（秘密情報なし）

Node.js 24 を使用する。

```bash
cd apps/web
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

通常の Next.js 開発サーバーで HTTP 確認する場合:

```bash
cd apps/web
npm run dev
```

別シェルから確認（ポートは表示された番号）:

```bash
curl -i http://localhost:3000/
curl -i http://localhost:3000/mint
curl -i http://localhost:3000/mint/sepolia
curl -i http://localhost:3000/sbt-mint/sepolia
curl -i http://localhost:3000/gasless-mint/sepolia
curl -i -o /dev/null -w '%{http_code}\n' http://localhost:3000/mint/blast-sepolia   # 404
curl -i -o /dev/null -w '%{http_code}\n' http://localhost:3000/mint/bsc-testnet    # 404
```

`NEXT_PUBLIC_PROJECT_ID` 未設定では、ヘッダーのウォレットボタンと Mint ボタンが「Wallet Unavailable」表示で無効になる。`RELAYER_PRIVATE_KEY` 未設定でもページ表示は可能。

### OpenNext / Workers preview

```bash
cd apps/web
npm run workers:preview
```

- ローカルの Workers ランタイム（workerd）で起動する。秘密情報なしで HTTP 確認できる。
- 既定では `http://localhost:8787` で待ち受ける。`curl -i` でトップ・各一覧・詳細ルート・画像・404・API 503 を確認する。
- `wrangler.jsonc` の `compatibility_date` はローカル workerd（`1.20261217.1`）に合わせて `2026-12-17` としている。workerd を更新した場合のみ互換日を再検討する。
- 画像は `images.unoptimized: true` により既存の静的アセットをそのまま配信する。
- `GASLESS_MINT_ENABLED` 未設定では `/api/get-mint-params` と `/api/mint` は 503 を返す。

## 4. 公開手順（実行は公開作業を明示的に依頼された場合のみ）

### 4.1 事前準備

1. Node.js 24 / npm で `cd apps/web && npm ci` が成功することを確認する。
2. `npm run lint`、`npm run typecheck`、`npm test`、`npm run build` が成功することを確認する。
3. `apps/web/wrangler.jsonc` の `name`（既定 `nft-minting-app-web`）が Cloudflare 側の Worker 名と一致するか確認する。必要なら公開前に変更する（本番ドメインやアカウント ID はハードコードしない）。
4. Cloudflare 側で Workers プロジェクト / ルートを準備する。

### 4.2 ビルド変数（Workers Builds またはビルド環境）

- `NEXT_PUBLIC_SITE_URL`: 公開ドメインのオリジン（例: `https://<your-domain>`）。末尾スラッシュなしを推奨。
- `NEXT_PUBLIC_PROJECT_ID`: Reown / WalletConnect Project ID（ウォレット接続を有効にする場合に設定）。

### 4.3 実行時 secret / 変数

- `RELAYER_PRIVATE_KEY`: Cloudflare Worker の secret として、所有者が専用の低残高テストネット用リレイヤーウォレットを用意して設定する。**値はここに記載しない**。リレイヤー用途専用のウォレットを使い、必要なテストネット残高のみを入れ、鍵の権限と残高を確認する。匿名公開時は未設定のままとするか、gasless API を無効のままにする。
- `GASLESS_MINT_ENABLED`: **初期値は無効**（未設定または `false`）。匿名公開では有効化しない。限定検証を行う場合のみ §4.4 を満たしたうえで `true` を設定する。

### 4.4 Gasless 限定検証・有効化（運用者向け）

匿名公開では `GASLESS_MINT_ENABLED` を有効にしない。検証が必要な場合でも、以下の条件をすべて満たす限定検証に留める。

1. **アクセス制限**: Cloudflare Access 等で `POST /api/get-mint-params` と `POST /api/mint` の両方を保護する。`workers.dev`、preview URL、直接の Worker ルートなど、Access を迂回できる経路も閉じる（または無効化する）。UI だけでなく API エンドポイント自体を制限する。
2. **リレイヤー**: 所有者が専用の低残高テストネット用リレイヤーウォレットを設定し、秘密鍵の保管先と権限を確認する。秘密鍵は secret としてのみ扱い、値をログ・チャット・リポジトリへ出さない。
   - 限定検証前に、対象コントラクトの `isRelayer(relayerAddress)` が `true` であることを確認する（必要に応じてオーナーが `setRelayerStatus(relayerAddress, true)` を実行する）。
   - 鍵を交代するときは、新リレイヤーを追加した後に旧アドレスの権限を `setRelayerStatus(oldAddress, false)` で解除し、`isRelayer(oldAddress)` が `false` になったことを確認する。旧秘密鍵は失効させる。
3. **レート / 予算管理**: 利用回数・レート・残高アラートの上限を設定し、テストネットであっても予算を管理する。検証終了後は `GASLESS_MINT_ENABLED` を無効へ戻し、必要ならリレイヤー残高を最小化する。
4. **既知の制約（公開前必須）**: 現実装のチェーンロックはインスタンス内のみに存在する。Workers の複数インスタンス / 同時リクエストをまたぐ排他制御やリプレイ対策（分散排他・冪等性の整備）が完了するまで、匿名の一般公開で gasless を有効にしない。
5. **応答確認**: `POST /api/mint` は確定時 200（`transactionHash`, `blockNumber`）、送信後の確認待ちは 202（`status: "pending"`, `transactionHash`）を返す。202 時は成功表示や再試行を促さず、対象ネットワークの explorer の tx リンク / ハッシュで確認する。無効時は 503 を返し、UI は利用不可メッセージを表示する。送信後の通信断や 502 / 504 等の proxy 応答は結果不明として扱い、成功表示・自動再送・再試行誘導をせず explorer での確認を案内する。

### 4.5 Git 連携（Workers Builds）設定

Workers Builds でリポジトリを接続して自動ビルド・公開する場合の設定:

| 項目 | 設定 |
| --- | --- |
| Root Directory | `apps/web` |
| Node.js | `24`（`apps/web/.nvmrc` を配置済み。または Build variable `NODE_VERSION=24`） |
| リポジトリ checkout | リポジトリ全体を checkout する（`apps/web` だけの部分 checkout / sparse checkout にしない） |
| Build command | `npm run workers:build`（lockfile 固定のスクリプト。`next build --webpack` と OpenNext バンドルを実行） |
| Deploy command | `npx opennextjs-cloudflare deploy`（ビルド済みの `.open-next` Worker を公開。再ビルドしない） |

- `apps/web/config/abi-map.ts` と `config/network-config.ts` は `../../../contract/ignition/deployments/...` を相対参照するため、Root Directory を `apps/web` にしてもリポジトリ全体の checkout が必要。`contract/ignition/deployments` は削除・移動しない。
- Build variables（`NEXT_PUBLIC_SITE_URL` / `NEXT_PUBLIC_PROJECT_ID`）は Build command 実行時に渡す。`RELAYER_PRIVATE_KEY` / `GASLESS_MINT_ENABLED` は Worker の Runtime secrets / variables に設定し、Build variables へ入れない。
- Deploy command は既に Build で生成された Worker を公開するコマンドにする（`workers:deploy` のようにビルドからやり直すスクリプトを Deploy command に指定しない）。

### 4.6 デプロイ

- Workers Builds を使う場合は §4.5 の設定で Build（`npm run workers:build`）と Deploy（`npx opennextjs-cloudflare deploy`）を分ける。
- ローカルビルドから公開する場合（明示依頼時のみ）:

```bash
cd apps/web
npm run workers:deploy
```

- 実行時変数を Dashboard 側で管理している場合、OpenNext の案内に従い deploy 時に `--keep-vars` を検討する（`npx opennextjs-cloudflare deploy -- --keep-vars`）。本リポジトリの `workers:deploy` スクリプトは標準の deploy を実行する。
- `upload` は新バージョンの段階公開用: `npm run workers:upload`。

## 5. 公開後チェック

1. トップページ、`/mint`、`/sbt-mint`、`/gasless-mint` と各アクティブネットワークの詳細 URL が表示される。
2. 旧 Blast Sepolia / BSC Testnet の URL が 404 になる。
3. ウォレット未設定ビルドでは「Wallet Unavailable」が表示され、画面が落ちない。設定ビルドでは AppKit の接続ボタンが表示される。
4. gasless 無効状態で gasless API が 503 を返す。限定検証で有効化した場合は §4.4 の保護が有効であること、200（確定）と 202（pending: `transactionHash` 付き）のレスポンス、および pending 時に explorer の tx リンクとハッシュが表示され、成功表示や再試行を誘導しないことを確認する。
5. SBT ミント画面で Remaining Supply がコントラクトの `remainingTotalSupply()`（累計発行数基準）と一致し、残数 0 で Sold Out になることを確認する。
6. エラーログに秘密情報や秘密鍵が出力されていないことを確認する。

## 6. 依存関係の既知残余（npm audit）

- `npm audit --omit=dev` の残余は、Reown AppKit / WalletConnect / x402 の推移依存にある Zod v3（`<4.6.6`、GHSA-mrhx-c7xc-m3w5）に由来する 1 件（複数親へ集計）のみ。
- Zod v3 を v4 へ強制上書きすると互換性を壊すため実施していない。
- `es-toolkit` / `semver`（7.x）/ `terser`（5.x）は同一メジャーの安全なパッチへ `overrides` で固定済み。
- Reown 側の対応版更新時に合わせて再評価する。

## 7. ロールバック / 緊急時

- Cloudflare Workers のバージョン履歴から直前の正常バージョンへロールバックする。
- gasless に問題がある場合は、まず `GASLESS_MINT_ENABLED` を無効（未設定 / `false`）にして API を 503 に戻す。次に必要なら Worker をロールバックする。
- `RELAYER_PRIVATE_KEY` の漏洩が疑われる場合は、リレイヤーキーをローテーションし、旧キーを失効させる。秘密情報の値をログやチャットへ出さない。
- Next.js / OpenNext / Wrangler のバージョン更新は、対応関係（`@opennextjs/cloudflare` の peer 範囲と Node.js 24 での実ビルド）を確認してから行う。
