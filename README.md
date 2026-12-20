# TalkPilot

営業担当者と面接を受ける応募者向けの会話支援アプリ。Next.js / React と Python / FastAPI を使用します。

## Docker Compose で起動

Docker Compose v2 を使い、リポジトリ直下で実行します。デモは .env なしで起動できます。

```sh
docker compose up --build
```

ブラウザで http://localhost:3000 を開きます。3000 番が使用中なら `APP_PORT=3100 docker compose up --build` で http://localhost:3100 を使えます。FastAPI は内部ネットワークからのみアクセスでき、Next.js が /api を中継します。

実際の音声・AI機能を使う場合は、初回のみ `cp .env.example .env` を実行し、.env に下記の接続設定を記入します。設定変更後は `docker compose up -d --build --wait` で反映し、ブラウザを再読み込みしてください。APIキーはバックエンドのみに渡されます。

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

## OpenAI と Azure OpenAI の切り替え

バックエンド起動時に `AI_PROVIDER` を読み取ります。どちらの設定も .env に保持しておけば、切り替えはこの値の変更だけで済みます。Docker Compose では初回ビルド後、`docker compose up -d --wait` で設定を反映できます。直接起動する場合は FastAPI を再起動します。切り替え前に進行中のセッションを終了し、反映後に画面を再読み込みして「設定」で接続先を確認してください。

### OpenAI（既定）

```dotenv
AI_PROVIDER=openai
OPENAI_API_KEY=
REALTIME_MODEL=gpt-realtime
TRANSCRIBE_MODEL=gpt-4o-mini-transcribe
TOOL_MODEL=gpt-6.2
```

APIキーを入力し、各モデルIDを契約で利用可能なものに変更してください。gpt-6.2 の利用可否は未確認です。

### Azure OpenAI

```dotenv
AI_PROVIDER=azure
AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com
AZURE_OPENAI_API_KEY=
AZURE_REALTIME_DEPLOYMENT=voice
AZURE_TRANSCRIBE_DEPLOYMENT=speech
AZURE_TOOL_DEPLOYMENT=tools
```

Azure リソースの HTTPS URL と API キーを入力します。voice、speech、tools は例です。同じリソースにある Realtime、文字起こし、助言・検索用モデルの実際のデプロイ名に置き換えてください。バックエンドは Azure の /openai/v1 を使い、WebRTC 接続にはサーバー側で取得した一時トークンを使います。認証は API キー方式です。

両接続先でツール用モデルには Responses API の構造化出力と web_search が必要です。Azure ではリージョン、モデル、組織の設定によって利用できる機能が異なります。接続先を自動で切り替えることはありません。/api/status の ready は設定の有無だけを表し、認証やモデルの利用可否は検証しません。

## 使い方と注意事項

- 初期画面は営業デモです。左上の「営業」から面接に切り替えられます。デモの発言と助言はサンプルで、検索対象は会話内のみです。
- 「新規セッション」で参加者の同意を確認してマイクに接続します。マイクは localhost または HTTPS で利用できます。単一マイクの音声には話者ラベルを付けず、手入力時は左下の「自分」「相手」で選択します。
- Next.js が /api を FastAPI に中継します。FastAPI は WebRTC の接続を仲介し、音声はブラウザから選択した接続先に直接送られます。Realtime が発話に応じてツールを選択し、ブラウザが FastAPI 経由で実行します。助言には直近の会話を使い、Web検索には検索語を送信します。機密情報を含めないでください。
- 履歴はタブのメモリ内だけに保持されます。再読み込みで消去されます。API利用料が発生します。ローカル利用を想定しており、外部に公開する前に認証と利用制限を追加してください。

## 検証

```sh
npm run build
.venv/bin/python -m unittest backend.test_main
```

バックエンドテストでは外部APIをモックします。
