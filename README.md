# TalkPilot

営業担当者と面接官向けの会話支援アプリ。Next.js / React と Python / FastAPI を使用します。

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
.venv/bin/python -m backend.speakers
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
OPENAI_VOICE_API=live
LIVE_MODEL=gpt-live-1.1
TOOL_MODEL=gpt-6.2
```

APIキーを入力し、各モデルIDを契約で利用可能なものに変更してください。gpt-6.2 の利用可否は未確認です。

### GPT-Live の使い方

既存の OpenAI 設定でも、更新後は `OPENAI_VOICE_API` を省略すると Live が選ばれます。初回は `docker compose up -d --build --wait` を実行し、ブラウザを再読み込みしてください。API キーがない場合はデモのみ利用できます。

1. 「設定」で音声モデルを確認し、「新規セッション」からマイクを接続します。
2. マイクの文字起こしを左側、GPT-Live が生成した応答を右側の「GPT-Live の応答」に受信順で表示します。スマートフォンでは「AIサポート」を開いてください。
3. 音声の再生はセッション開始時にオフです。「音声オフ」を押すと再生を有効にできます。音声を再生しない場合もサーバーで音声が生成され、利用料が発生します。マイクのミュートは入力と面接の定期分析を止めます。一時停止は入力と再生を止めますが、接続は維持されるため、使い終えたら「終了」を押してください。
4. 通常の応答は Live が直接生成します。「詳しいアドバイスを取得」、手入力、詳細な助言の委任、Web検索タブでは引き続き TOOL_MODEL を使います。

FastAPI は `POST /v1/live/sessions` で WebRTC の接続を仲介し、ブラウザには SDP 応答だけを返します。Live の文字起こしには `TRANSCRIBE_MODEL` を使いません。利用できる Live モデルはアカウントにより異なります。接続に失敗した場合に他のモデルへ自動で切り替えることはありません。

### GPT-Live の事前指示

営業では `backend/prompts/live.txt` と `sales.txt` を組み合わせます。面接では `backend/prompts/interview.txt` を使用し、応募者の回答を代筆せず、面接官が次に聞ける質問を提案します。詳細な助言も面接官向けに質問の狙い、確認できたこと、追加確認点を提示します。

### 面接の文字起こしと助言履歴

「新規セッション」から「面接（面接官向け）」を選びます。面接では声の登録や照合を行いません。マイク音声と手入力を話者名なしで発言順に表示し、会話の内容から未確認の点を探します。

**面接中の5秒ごとの分析**　OpenAI の GPT-Live でマイクに接続すると、発話が終わる前から5秒ごとに新しい文字起こしを確認します。前回までの文脈と新しい発言（各最大6,000文字）、直近の質問を FastAPI 経由で GPT-6.2 に送ります。通常の GPT-Live の応答とは独立して、右側の「GPT-6.2 の深掘り質問」に質問とその狙いを表示します。確認すべき点がない場合や同じ質問の場合は表示を更新しません。

定期分析には `TOOL_MODEL` と別に固定の `gpt-6.2` を使います。利用権限と構造化出力への対応が必要です。新しい文字がなければ送信しません。連続して話した場合は最大で毎分12回の追加リクエストが発生します。5秒は分析を開始する間隔です。前の処理が続いているときは、新しい発言を次の空いた回にまとめます。ミュート、一時停止、終了時には処理中の結果を破棄します。送信済みの分は課金される場合があります。営業、デモ、従来の Realtime、Azure ではこの定期分析を行いません。

営業・面接ともに、GPT-Live の最新の助言を上部に表示し、過去の助言を同じ画面に新しい順で残します。文字の断片は一つの助言にまとめ、応答の間隔で区切ります。終了後は「履歴」からセッションを選び「面接の助言」（営業は「GPT-Live の助言」）と「会話履歴」を切り替えられます。保存範囲は同じタブのメモリ内で、再読み込みやタブを閉じると消えます。

指示を編集した場合は新規セッションから反映されます。Docker Compose では先に `docker compose up -d --build backend` を実行してください。

### 営業専用の対面モード（GPT-Live、2人用）

1. 更新後は `docker compose up -d --build --wait` を実行します。ビルド中に [Sherpa-ONNX の公開モデル](https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models) から WeSpeaker ResNet34 LM（約26 MB）を取得し、SHA-256 を検証します。Docker を使わない場合は上記の `python -m backend.speakers` で取得します。
2. 相手の同意を得て「新規セッション」→「同意を確認して対面の話者登録へ」を選択します。自分、相手が同じマイクに向かって一人ずつ4秒ずつ話し、「話者分離を開始」を押します。通常のマイク接続では話者分離を行いません。
3. 左側には GPT-Live の入力文字を順次表示し、音声の照合が終わると「自分」「相手」「不明」を更新します。誤判定は発言上部の話者名から変更できます。相手の発言中は提案を継続し、自分と判定した間は自動提案の表示更新と読み上げを抑えます。
4. 相手の質問と判定した場合は回答を優先するよう GPT-Live に伝え、TOOL_MODEL の詳細な回答候補も自動取得します。追加のAPI利用料が発生します。質問検出は日本語の語尾や疑問符を使うため、見逃しや誤検出があります。

**音声とプライバシー**　登録音声はこのアプリの FastAPI のみで処理します。会話中は既存の GPT-Live への音声送信と並行し、同じマイクから直近最大1.4秒の音声を約0.4秒間隔で FastAPI に送ります。音声や声の特徴をアプリのファイルやDBには保存しません。照合用の特徴はブラウザのセッション中だけ保持します。終了すると声の再登録が必要です。外部の話者識別サービスや追加のAPIキーは不要です。

**制約**　発話を時間ごとに分類する方式で、同時発話を2本の音声に分離するものではありません。判定には約1秒分の音声と通信・推論時間が必要です。短い発言、声の重なり、騒音、反響、似た声、通信遅延によって「不明」や誤判定が起こり得ます。判定前は GPT-Live の即時性を優先するため、自分の発言でも提案が先に届く場合があります。音声再生を使うときはイヤホンを推奨します。本人認証には使用しないでください。

### 従来の OpenAI Realtime を使う場合

```dotenv
OPENAI_VOICE_API=realtime
REALTIME_MODEL=gpt-realtime-2.1
TRANSCRIBE_MODEL=gpt-transcribe
```

### Azure OpenAI

```dotenv
AI_PROVIDER=azure
AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com
AZURE_OPENAI_API_KEY=
AZURE_REALTIME_DEPLOYMENT=voice
AZURE_TRANSCRIBE_DEPLOYMENT=speech
AZURE_TOOL_DEPLOYMENT=tools
```

Azure の場合は OPENAI_VOICE_API にかかわらず従来の Realtime 接続を使用します。Azure リソースの HTTPS URL と API キーを入力します。voice、speech、tools は例です。同じリソースにある Realtime、文字起こし、助言・検索用モデルの実際のデプロイ名に置き換えてください。バックエンドは Azure の /openai/v1 を使い、WebRTC 接続にはサーバー側で取得した一時トークンを使います。認証は API キー方式です。

両接続先でツール用モデルには Responses API の構造化出力と web_search が必要です。Azure ではリージョン、モデル、組織の設定によって利用できる機能が異なります。接続先を自動で切り替えることはありません。/api/status の ready は設定の有無だけを表し、認証やモデルの利用可否は検証しません。

## 使い方と注意事項

- 初期画面は営業デモです。左上の「営業」から面接に切り替えられます。デモの発言と助言はサンプルで、検索対象は会話内のみです。
- 「新規セッション」で参加者の同意を確認してマイクに接続します。マイクは localhost または HTTPS で利用できます。対面モード以外では音声に話者ラベルを付けません。手入力時は左下の「自分」「相手」で選択します。
- Next.js が /api を FastAPI に中継します。FastAPI は WebRTC の接続を仲介し、音声はブラウザから選択した接続先に直接送られます。従来の Realtime モードでは、Realtime が発話に応じてツールを選択し、ブラウザが FastAPI 経由で実行します。助言には直近の会話を使い、Web検索には検索語を送信します。機密情報を含めないでください。
- 履歴はタブのメモリ内だけに保持されます。再読み込みで消去されます。API利用料が発生します。ローカル利用を想定しており、外部に公開する前に認証と利用制限を追加してください。

## マイク接続後に文字や助言が出ない場合

GPT-Live の場合は、まず「設定」で LIVE_MODEL が表示されているか確認します。接続後は「発話待ち」になり、入力の文字が届くと「発話を検出」に変わります。エラー時は Live の利用権限とモデル ID を確認してください。

以下は従来の Realtime 用です。OpenAI で `REALTIME_MODEL=gpt-realtime-2.1` と `TRANSCRIBE_MODEL=gpt-transcribe` を使う場合、後者には日本語のヒントを `languages: ["ja"]` で渡します。コード更新後は `docker compose up -d --build --wait` を実行し、ページを再読み込みしてください。「設定」で音声、文字起こし、助言・検索のモデルを確認してから、新規セッションでマイクを接続します。

- 「発話待ち」で短く話し、約1秒黙ります。「発話を検出」にならず「音声未検出」と出たら、OSとブラウザで使用中のマイク、ミュート、入力レベルを確認します。
- 「文字起こし中…」のままの場合は、文字起こしモデルとエラーコードを確認します。途中の文字は差分イベントがある場合のみ表示します。
- 手動入力でも助言が出なければ、`TOOL_MODEL` の利用権限と構造化出力への対応を確認します。助言は画面に表示し、音声では読み上げません。

## 検証

```sh
npm run build
node --test tests/*.test.mjs
.venv/bin/python -m unittest backend.test_main
```

バックエンドテストでは外部APIをモックします。
