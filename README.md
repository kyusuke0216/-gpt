# TalkPilot 面接ナビ

面接官のための Next.js / React と FastAPI のアプリです。初期画面は架空の面接を使ったデモで、ルールに基づいて動きます。デモの発言は外部AIに送信されません。

## 面接を進める

1. 「ナレッジ」から匿名化した過去の事例を登録します。標準の面接ヒントも検索できます。
2. 「新しい面接」で面接名、入力方法、確認項目を設定します。項目は1行に1つ、最大20件です。マイクの使用と外部サービスへの送信には事前に参加者の同意を得てください。
3. 左に話者を分けずに発言を表示します。手入力で発言を追加できます。
4. 右に次の質問と狙い、チェックリスト、関連資料を表示します。時刻は面接開始からの経過時間です。助言履歴から過去の質問も見られます。再分析ボタンで直近の会話を再送できます。
5. チェック済み項目の右端から根拠を確認できます。手動で変更した項目は「自動判定に戻す」までその状態を優先します。自動判定には誤りがあり得ます。採否の決定や候補者の評価には使わないでください。

「一時停止」はマイクと分析を停止します。「終了」後もページ上で内容を確認できます。会話と助言履歴は次の面接開始またはページの再読み込みで消えます。

## 単一の面接エージェント

- GPT-Live は WebRTC で音声を受け、発話途中から文字起こしを返します。独自の助言や音声は再生しません。従来の Realtime 接続では発話確定後に分析対象へ追加します。
- `app/interview.mjs` は新しい発言があれば5秒ごとに処理します。手入力は即時に処理します。分析中の追加分は次の周期にまとめ、同時リクエストを抑制します。連続発話では毎分最大12回の自動分析に加え、音声APIや手動分析の料金が発生し得ます。
- `app/data.mjs` は会話の末尾220文字と資料の連続する2文字の一致やタグに基づいて検索します。登録事例はこのブラウザの同一オリジンの localStorage に平文保存されます。共有端末では他の利用者も読めるため、個人情報や機密情報を登録しないでください。事例の詳細から削除できます。
- `POST /api/interview/analyze` は直前の文脈と追加発言（各最大6000文字）、最近の提案10件、チェックリスト、関連資料最大3件を使用します。1回の Responses API 呼び出しで質問と確認項目をまとめて生成します。指示は `backend/prompts/interview.txt` にあります。根拠の引用を会話本文と照合し、新しい質問がない場合もチェックを更新します。
- 登録事例の手動検索はブラウザ内で実行します。アプリは録音や面接記録をサーバーに保存しません。外部サービスのデータ保持条件を確認し、認証のないこのアプリを直接インターネットに公開しないでください。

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

## 接続設定

`.env.example` を参照してください。変更後はバックエンドを再起動します。マイクには localhost または HTTPS が必要です。

| 設定 | 用途 |
| --- | --- |
| AI_PROVIDER=openai | OPENAI_API_KEY と各モデルの利用権限が必要です |
| OPENAI_VOICE_API=live | LIVE_MODEL（既定 gpt-live-1.1）で文字起こしします |
| OPENAI_VOICE_API=realtime | REALTIME_MODEL で接続し TRANSCRIBE_MODEL で文字起こしします |
| TOOL_MODEL | 面接エージェントのモデルです。既定は gpt-6.2 です |
| AI_PROVIDER=azure | AZURE_OPENAI_ENDPOINT にリソースの HTTPS URL、AZURE_OPENAI_API_KEY にキーを設定します |
| AZURE_REALTIME_DEPLOYMENT / AZURE_TRANSCRIBE_DEPLOYMENT | Azure では Realtime と文字起こしのデプロイ名を使用します |
| AZURE_TOOL_DEPLOYMENT | Azure での面接エージェントのデプロイ名です |

どちらの接続先でも分析モデルには Responses API の構造化出力機能が必要です。`/api/status` の ready は設定の有無を示します。モデルの利用権限は実際の接続時に確認されます。

## テスト

```sh
node --test --test-isolation=none tests/*.test.mjs
python -m unittest backend.test_main
npm run build
docker compose config --quiet
```
