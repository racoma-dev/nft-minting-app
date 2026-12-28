# NFT Minting App - Contract

ERC721A ベースの NFT コントラクト（Standard / Gasless / Soulbound）と、Hardhat 2 + Ignition によるコンパイル・テスト・デプロイ手順です。

## 前提環境

- Node.js 20 以上（Node 24.24.0 で動作確認済み）
- Yarn 1.22.22（`packageManager` に固定。グローバルに `yarn` がない場合は `npx --yes yarn@1.22.22 ...` で実行）
- ローカルのコンパイル・テスト・デプロイ検証に `.env` や認証情報は不要です。

## セットアップとローカル検証

```bash
cd contract
npx --yes yarn@1.22.22 install --frozen-lockfile
npx --yes yarn@1.22.22 compile
npx --yes yarn@1.22.22 test
npx --yes yarn@1.22.22 typecheck
```

Hardhat のローカル環境で 3 種類のデプロイスクリプトを検証する場合:

```bash
npx --yes yarn@1.22.22 verify:local-deploy
```

- in-process の `hardhat` ネットワーク（一時的なローカル環境）のみを使い、外部ネットワークへは送信しません。
- `verify:local-deploy` はローカル検証用の固定公開ダミーアドレス `0x000000000000000000000000000000000000dEaD` を初期リレイヤーに設定します。秘密鍵や `.env` の実値は不要です。
- `verify:local-deploy` は OS のシェルラッパーに依存せず、Node.js から Hardhat CLI を直接起動します。
- 個別に実行する場合:

```bash
./node_modules/.bin/hardhat run scripts/erc721a/deploy.ts --network hardhat
RELAYER_ADDRESS=0x000000000000000000000000000000000000dEaD \
  ./node_modules/.bin/hardhat run scripts/gasless-erc721a/deploy.ts --network hardhat
./node_modules/.bin/hardhat run scripts/soulbound-erc721a/deploy.ts --network hardhat
```

- 上記の `0x000000000000000000000000000000000000dEaD` はローカル検証専用の公開ダミーアドレスです。実際のデプロイでは、明示的な公開リレイヤーアドレスに置き換えてください。
- `deploy-*` スクリプトを `--network` なしで実行した場合も in-process の `hardhat` ネットワーク（永続化されないローカル環境）になります。スクリプトはローカル実行であることを表示します。公開ネットワークへ出す場合は必ず `--network sepolia` のように対象ネットワーク名を明示してください。
- ローカル検証時は `.env` が自動で読み込まれないよう、`.env` の存在を確認するか、`.env` と Ignition のデプロイ履歴を含まない隔離ディレクトリで実行してください。秘密情報を検証ログへ出力しないでください。

## 依存関係と設定

- Hardhat 2.30 系 / Hardhat Toolbox 6 系 / 各公式プラグインの互換バージョンに更新済みです。
- Solidity のコンパイラ設定（`0.8.24`）、コントラクト ABI、署名方式は維持しています。既存デプロイ済みコントラクトとの ABI 互換性があり、再デプロイは不要です。
- 依存バージョンの固定と再現性のため、OpenZeppelin Contracts は `5.0.2`、ERC721A は `4.3.0` に固定しています。

## デプロイ手順（後日実行用）

1. `.env.example` を `.env` にコピーし、必要な項目だけを設定します（`.env` はコミットしません）。
   - `DEPLOYER_KEY`: デプロイヤー秘密鍵（現在の設定では `0x` なしで指定）
   - `RELAYER_ADDRESS`: `GaslessERC721A` の初期リレイヤーの公開アドレス。**必須**で、ゼロアドレス・不正なアドレスは拒否されます。
   - `IGNITION_DEPLOYMENT_ID`: 任意。同一チェーンで新しいデプロイを明示的に分けたい場合に指定します。
   - `ETHERSCAN_API_KEY`: Etherscan V2 の単一 API キー。Etherscan V2 対応チェーンの検証で共用します。旧来のチェーン別スキャン API キーは使用しません。
   - 使用するネットワークの RPC URL（または対応する Alchemy URL）
2. デプロイヤーと初期リレイヤーは別アカウントにできます。`RELAYER_ADDRESS` に明示的な公開アドレスを設定してください（同じアカウントを指定する場合も明示が必要です）。
   - 初期リレイヤーのゼロアドレス・不正アドレス検査は、**提供しているデプロイスクリプト経由で実行されます**。Ignition モジュールやコントラクトのコンストラクタ自体は任意の `address` を受け付けるため、Ignition を直接実行する場合は呼び出し側で検証してください。
3. コンパイル後、対象ネットワークを明示して実行します。

```bash
./node_modules/.bin/hardhat compile

# StandardERC721A
./node_modules/.bin/hardhat run scripts/erc721a/deploy.ts --network sepolia

# GaslessERC721A（.env の RELAYER_ADDRESS が必須）
./node_modules/.bin/hardhat run scripts/gasless-erc721a/deploy.ts --network sepolia

# SoulboundERC721A
./node_modules/.bin/hardhat run scripts/soulbound-erc721a/deploy.ts --network sepolia
```

### 既存のデプロイ履歴との扱い（再開と新規）

- `IGNITION_DEPLOYMENT_ID` を設定しない場合、Ignition はチェーン ID から決まる既定の履歴（`chain-...`）を使用します。同じネットワークで再実行すると、その履歴を再開・照合します。
- 既存チェーンに**意図的に新しいコントラクトをデプロイ**する場合は、3 スクリプト共通で使える任意の `IGNITION_DEPLOYMENT_ID` を指定し、既存履歴と分離してください。ID は英字で始まり、英数字・ハイフン・アンダースコアのみ使用できます。
- **再開**する場合は前回と同じ ID（または未指定の既定履歴）を使います。**新規**デプロイのつもりで既存の ID や既定履歴を再利用しないでください。既存の Ignition 履歴は削除・変更せず、新しい ID で別履歴として作成します。
- デプロイ後は、出力されたネットワーク名とコントラクトアドレスを控え、Web アプリ側のネットワーク設定（例: `apps/web/config/network-config.ts` の該当チェーン設定や関連する環境変数）を新しいアドレスに更新してください。既存コントラクトを継続利用する場合は Web 設定の変更は不要です。

### 失敗時の表示

- デプロイ・運用 CLI は失敗時に `[設定]`、`[送信]`、`[送信/確認]`、`[確認]`、`[検証]`、`[読取]`、`[署名]`、`[内部]` の固定分類を表示し、非ゼロ終了します。
- エラーオブジェクト、例外メッセージ、`shortMessage`、`reason`、RPC URL などは出力しません。
- デプロイ時のガス代は、新規作成トランザクションのレシートの `contractAddress` が対象コントラクトアドレスと一致した場合のみ表示します。Ignition の履歴再利用などで一致を確認できない場合は表示を省略し、推測値を出しません。
- 検証だけ失敗した場合はデプロイ自体が完了している可能性があるため、出力されたコントラクトアドレスを確認し、必要なら `hardhat verify` CLI を手動で再実行してください。

#### 手動検証（`hardhat verify` CLI）

以下は Sepolia とモジュール既定値の例です。先頭のダミーアドレスを実際にデプロイしたアドレスへ置き換え、Gasless の末尾は実際の初期リレイヤーアドレスへ置き換えてください。

```bash
# StandardERC721A
./node_modules/.bin/hardhat verify --network sepolia 0x000000000000000000000000000000000000dEaD "Standard ERC721A" "SERC721A" "" 30 5

# GaslessERC721A（末尾は初期リレイヤーアドレス）
./node_modules/.bin/hardhat verify --network sepolia 0x000000000000000000000000000000000000dEaD "Gasless ERC721A" "GLERC721A" "" 30 3 0x000000000000000000000000000000000000dEaD

# SoulboundERC721A
./node_modules/.bin/hardhat verify --network sepolia 0x000000000000000000000000000000000000dEaD "Soulbound ERC721A" "SBERC721A" "" 30 3
```

### ネットワークについて

- `hardhat.config.ts` にはアーカイブ用の Blast Sepolia と、Sepolia、Amoy、BSC Testnet、Optimism Sepolia、Arbitrum Sepolia、Base Sepolia、Linea Sepolia、Bera Bartio、ZKsync Sepolia の設定があります。
- 検証は Etherscan V2 の単一 `ETHERSCAN_API_KEY` 方式です。公式の Etherscan V2 chainlist (`https://api.etherscan.io/v2/chainlist`) で対応が確認できる設定済みネットワークは Sepolia, BSC Testnet, Amoy, Base Sepolia, Arbitrum Sepolia, Linea Sepolia, Optimism Sepolia の 7 件です。
- **Etherscan V2 非対応の Blast Sepolia, Bera Bartio, ZKsync Sepolia は、既定の自動検証を無条件に実行せずスキップします。** 既存のネットワーク設定識別子は維持しています。非対応チェーンで検証が必要な場合は、別の検証手段を個別に検討してください。
- Amoy の確認済み公開 RPC: `https://polygon-amoy-bor-rpc.publicnode.com`
- **Blast Sepolia は RPC 不通・運用終了のため、新規デプロイには使用しないでください。** 既存の設定とアーカイブは保持しています。
- ZKsync Sepolia は既存設定にデプロイ方式の TODO があります。新規利用時は個別に確認してください。

### 既存デプロイとの関係

既存のテストネット **6 チェーン × 3 コントラクト**（Blast Sepolia はこの 6 チェーンに含めない別枠のアーカイブ）は、保存済みバイトコードとの一致が確認済みです。今回の変更はスクリプト・テスト・ドキュメント・開発依存のみで、Solidity ソースと ABI・署名仕様は変更していないため、再デプロイは不要です。

## 所有者向け注意事項

- `GaslessERC721A` と `SoulboundERC721A` の `remainingTotalSupply()` は `maxSupply - _totalMinted()` を計算します。発行済み数より小さい `maxSupply` を `setMaxSupply` で設定すると、残数読み取りやミントが underflow で失敗します。**所有者は `maxSupply` を発行済み数以上に保ってください。** 誤って下げた場合は、発行済み数以上の値へ戻すことで復旧できます。
- ウォレット単位の上限にも同様の underflow があります。`remainingMintAmount(wallet)` は `getCurrentMintLimit(wallet) - mintedAmount[wallet]` を計算するため、`maxMintPerAddress` やそのウォレットの `temporaryMintLimit` を既存の `mintedAmount[wallet]` より小さくすると、そのウォレットの残数読み取りやミントが失敗します。**所有者は既存のミント済み数を下回る上限へ変更しないでください。** 誤って下げた場合は、既存の `mintedAmount[wallet]` 以上の上限へ戻してください。
- `temporaryMintLimit[wallet] = 0` は「上限 0（ミント不可）」や「無制限」ではなく、**既定の `maxMintPerAddress` に戻す**という意味です。個別の上限を設定したい場合は 1 以上の値を指定してください。
- 初期リレイヤーのゼロアドレス・不正アドレス検査は提供デプロイスクリプト経由でのみ行われます。直接 Ignition やコントラクトをデプロイする場合は呼び出し側で検証してください。
- Sepolia の既存 `GaslessERC721A` の NFT メタデータは相対 URI を返すため、公開配信するには所有者が後から正しい公開ベース URI を設定してください。コントラクトの再デプロイは不要です。
- `setMaxSupply` / `setMaxMintPerAddress` / `setPaused` / `setBaseURI` / `setRelayerStatus` / `setTemporaryMintLimit` / `setBurnEnabled` は所有者のみ実行できます。変更後はイベントとオンチェーン状態を確認してください。
- ガスレスミントの署名メッセージは次の順序の `abi.encodePacked` です: `(address relayer, address signer, uint256 quantity, uint256 nonce, uint256 expiry, address contract)`。CLI もこの形式で署名し、署名値やエラー詳細は出力しません。
- ガスレスミント CLI (`scripts/gasless-erc721a/mint.ts`) は `CONTRACT_ADDRESS`、`USER_PRIVATE_KEY`、`RELAYER_PRIVATE_KEY` が必要です。コントラクトのアタッチと nonce 読み取りは `relayerWallet` を明示的な runner として行うため、`DEPLOYER_KEY` なしでも実行できます。
- Soulbound バーン CLI (`scripts/soulbound-erc721a/burn.ts`) は `CONTRACT_ADDRESS`、`DEPLOYER_KEY`、`BURN_TOKEN_ID` が必須です。固定のトークン ID はありません。送信前に接続先ネットワーク（chainId と設定の一致）、`getCode` によるコントラクト存在、コントラクト ABI の `ownerOf` によるトークン存在・所有者を検証し、対象ネットワーク・コントラクト・トークン ID を表示します。またトランザクション確定時に対象コントラクトが対象トークンについて `Burned` イベント（`from` は送信前のトークン所有者、`tokenId` は指定 ID）を発行したことを照合してから成功表示します。複数トークンを扱う場合は 1 件ずつ `BURN_TOKEN_ID` を指定して実行してください。

## ディレクトリ構成

- `contracts/`: Solidity コントラクト
- `ignition/modules/`: Ignition デプロイモジュール
- `scripts/`: デプロイ・運用 CLI
- `test/`: Hardhat テスト
