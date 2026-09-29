# 市民開発アプリ管理システム Web版（React）

Windows Forms 版（`../citizen-dev-mgmt`）と**同一仕様・同一データベース**の Web アプリケーションです。
ブラウザから同じタスク・チャット・ガントチャートを扱えます。

- **画面**: React 19 + TypeScript + Vite（グラフとガントチャートは依存ライブラリなしの自前SVG描画）
- **サーバ**: Node.js 24 + Express 5 + TypeScript（`tsx` で直接実行。ビルド不要）
- **DB**: Microsoft SQL Server（WinForms 版と同じ `CitizenDevMgmtDb` を共有）
- **共通ロジック**: `shared/` に日程計算・月別集計・入力チェックを置き、サーバと画面の両方から利用

## 実装した機能（WinForms 版と同じ）

| # | 要件 | 画面 |
|---|------|------|
| ① | タスク一覧と詳細（目的別カテゴリ） | タスク一覧・詳細（絞り込み・色分け・CSV出力・詳細ダイアログ） |
| ② | ガントチャート | ガントチャート（予定／実績バー・進捗・依存線・本日線・マイルストーン・日／週／月切替） |
| ③ | 月別開発状況確認 | 月別開発状況（件数と工数のグラフ・月別集計表・カテゴリ×月のクロス集計） |
| ④ | 各タスクへのチャット | タスク詳細の「チャット」タブ（投稿・編集・削除・未読管理・自動更新） |

加えてダッシュボード／アプリ台帳／マスタ管理／ログイン（役割5種）／変更履歴／依存関係の循環チェックも同様に備えています。

## 前提

| 項目 | 内容 |
|------|------|
| Node.js | 24 以降（`process.loadEnvFile` を使用） |
| DB | SQL Server 2019 以降。`CitizenDevMgmtDb` が作成済みであること（WinForms 版の `db/*.sql` で構築） |
| 認証 | Node の SQL Server ドライバは Windows 統合認証に対応しないため、**SQL Server 認証（混合モード）が必要** |

## セットアップ

### 1. 依存パッケージを入れる

```bash
npm install
```

### 2. Web版専用のSQLログインを作る（初回のみ）

```bash
pwsh -File build/setup-sql-login.ps1
```

このスクリプトは次を行います。管理者権限は不要です。

1. SQL Server の認証モードを混合モードに変更（`xp_instance_regwrite` で `LoginMode=2`）
2. Web版専用ログイン `citizendev_web` を作成（パスワードは自動生成し `server/.env` にのみ書き出す）
3. `CitizenDevMgmtDb` に `db_datareader` / `db_datawriter` のみを付与（DDL権限やサーバ権限は与えない）

### 3. SQL Server を再起動する（初回のみ・管理者権限が必要）

認証モードの変更はサービス再起動で反映されます。次のスクリプトを実行すると UAC で昇格して再起動します。

```powershell
pwsh -File build/restart-sql-service.ps1
```

管理者の PowerShell から直接実行する場合は次と同じです。

```powershell
Restart-Service 'MSSQL$SQLEXPRESS' -Force
```

WinForms 版は Windows 認証のままなので、この変更による影響はありません（`sa` も無効のままです）。

### 4. 起動する

```bash
npm start
```

`http://localhost:5180/` をブラウザで開きます（React をビルドして Express から配信します）。

開発時は次のコマンドで Vite の開発サーバ（`http://localhost:5173/`）と API サーバを同時に起動できます。

```bash
npm run dev
```

### 5. ログインする

デモデータの利用者はいずれもパスワード `Passw0rd!` です。

| ログインID | 氏名 | 役割 | 主な権限 |
|-----------|------|------|---------|
| `admin` | 管理者 太郎 | システム管理者 | すべての操作 |
| `yamada` | 山田 健一 | 推進事務局 | タスク・アプリ・マスタの保守 |
| `suzuki` | 鈴木 大輔 | 市民開発者 | タスク・アプリの登録・編集 |
| `yamamoto` | 山本 恵子 | レビュア | タスクの編集、チャット |
| `kimura` | 木村 亜希 | 閲覧のみ | 参照のみ（更新・投稿は不可） |

## テスト

```bash
npm test
```

95件（共通ロジック74件＋API結合21件）を実行します。

- `tests/shared.test.ts` … 日付・入力チェック・日程／依存・ガント座標・月別集計・CSV（DB不要）
- `tests/api.test.ts` … 実際の SQL Server に対する API 結合テスト（ログイン、CRUD、チャット、権限、集計など）

API結合テストは実データベースを使いますが、作成したタスク・アプリ・カテゴリは後始末で削除するため、
実行前後でデモデータの件数は変わりません。

## 主なAPI

| メソッド | パス | 内容 |
|---------|------|------|
| POST | `/api/auth/login` `/api/auth/logout` | ログイン／ログアウト（HttpOnly Cookie の署名付きセッション） |
| GET | `/api/masters` | カテゴリ・状態・利用者・部署・プラットフォーム |
| GET/POST/PUT/DELETE | `/api/tasks` `/api/tasks/:id` | タスクの検索・登録・更新・削除 |
| GET/POST | `/api/tasks/:id/comments` | チャットの取得・投稿（`/read` で既読化） |
| GET | `/api/tasks/:id/history` `/api/tasks/:id/dependencies` | 変更履歴・依存関係 |
| GET/POST/PUT | `/api/apps` | アプリ台帳 |
| GET | `/api/reports/dashboard` `/api/reports/monthly` `/api/reports/gantt` | 集計 |

## フォルダ構成

```
citizen-dev-mgmt-web
├─ shared/          日付・ガント座標計算・月別集計・入力チェック・CSV（サーバと画面で共用）
├─ server/          Express + mssql
│   └─ src/
│       ├─ db/            接続プールとSQL実行
│       ├─ repositories/  SQL（タスク・アプリ・チャット・履歴・集計）
│       ├─ services/      認証・タスク・チャットの業務ロジック
│       ├─ middleware/    セッションと権限チェック
│       └─ routes/        APIエンドポイント
├─ client/          React + Vite
│   └─ src/
│       ├─ pages/         6つの画面
│       ├─ components/    ガント・チャット・グラフ・ダイアログ
│       └─ api/           APIクライアント
├─ tests/           単体テストとAPI結合テスト
├─ build/           SQLログイン作成スクリプト
└─ docs/            設計書
```

詳細は [docs/設計書.md](docs/設計書.md) を参照してください。

## WinForms 版との違い

| 観点 | WinForms 版 | Web版（本アプリ） |
|------|------------|------------------|
| 起動 | exe を直接実行 | `npm start` 後にブラウザで開く |
| DB接続 | クライアントから直接（Windows認証） | Express 経由（SQL Server 認証・最小権限のログイン） |
| 認証 | アプリ内のパスワード認証 | 同左＋HttpOnly Cookie のセッション |
| ガント操作 | ホイール／Shift+ホイールでスクロール | 通常のスクロール（左列は固定表示） |
| データ | 同じ `CitizenDevMgmtDb` を共有（どちらで更新しても即反映） | 同左 |

## 既知の制約

- 認証はローカル検証用の簡易実装です（SHA-256＋ソルト、HTTP・Cookie は `secure` 無効）。社外公開には HTTPS 化と認証基盤の見直しが必要です。
- チャットの添付ファイル、メンション通知は未実装です。
- ガントチャートはドラッグによる日程変更に対応していません（日程は詳細ダイアログで編集します）。
- `server/.env` にはDBパスワードが平文で入ります。共有・コミットしないでください（`.gitignore` 済み）。
