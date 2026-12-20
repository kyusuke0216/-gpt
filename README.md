# TalkPilot

営業担当者と面接を受ける応募者向けの会話支援アプリ。Next.js / React と Python / FastAPI を使用します。

## Docker Compose で起動

Docker Compose v2 を使い、リポジトリ直下で実行します。デモは .env なしで起動できます。

```sh
docker compose up --build
```

ブラウザで http://localhost:3000 を開きます。3000 番が使用中なら `APP_PORT=3100 docker compose up --build` で http://localhost:3100 を使えます。FastAPI は内部ネットワークからのみアクセスでき、Next.js が /api を中継します。

実際の音声・AI機能を使う場合は、初回のみ `cp .env.example .env` を実行し、.env に OPENAI_API_KEY と利用可能なモデル名を設定します。設定変更後は `docker compose up -d --build --wait` で反映し、ブラウザを再読み込みしてください。APIキーはバックエンドのみに渡されます。

- 稼働確認は `docker compose ps` または http://localhost:3000/api/status で行います。キー未設定のデモでは ready が false になります。
- ログは `docker compose logs -f` で確認できます。
- 停止してコンテナを削除するには `docker compose down` を実行します。

### プロキシ環境でビルド時に証明書エラーが出る場合

ホスト側で信頼済みの PEM 形式の CA バンドルを指定します。ビルド中だけマウントされます。

```sh
SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt docker compose -f compose.yaml -f compose.ca.yaml up --build
```

## Docker を使わずに起動

Node.js 22 以上、Python 3.12 推奨。リポジトリ直下で実行してください。

```sh
npm ci
python -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
cp .env.example .env
.venv/bin/python -m uvicorn backend.main:app --port 8100 --env-file .env
```

別のターミナルで次を実行し、http://localhost:3000 を開きます。

```sh
npm run dev -- -H 127.0.0.1
```

## 使い方と注意事項

- 初期画面は営業デモです。左上の「営業」から面接に切り替えられます。デモの発言と助言はサンプルで、検索対象は会話内のみです。
- 実際の接続には .env の OPENAI_API_KEY を設定して FastAPI を再起動し、ブラウザを再読み込みします。REALTIME_MODEL と TOOL_MODEL は契約で利用可能なモデルIDに合わせてください。既定の gpt-6.2 の利用可否は未確認です。ツール用モデルには Responses API の Web 検索と構造化出力が必要です。
- 「新規セッション」で参加者の同意を確認してマイクに接続します。マイクは localhost または HTTPS で利用できます。単一マイクの音声には話者ラベルを付けず、手入力時は左下の「自分」「相手」で選択します。
- Next.js が /api を FastAPI に中継します。FastAPI は WebRTC の接続を仲介し、音声はブラウザから OpenAI に直接送られます。Realtime が発話に応じてツールを選択し、ブラウザが FastAPI 経由で実行します。助言には直近の会話を使い、Web検索には検索語を送信します。機密情報を含めないでください。
- 履歴はタブのメモリ内だけに保持されます。再読み込みで消去されます。API利用料が発生します。ローカル利用を想定しており、外部に公開する前に認証と利用制限を追加してください。

## 検証

```sh
npm run build
.venv/bin/python -m unittest backend.test_main
```

バックエンドテストでは外部APIをモックします。
