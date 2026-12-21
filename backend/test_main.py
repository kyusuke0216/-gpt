import json
import os
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import main


class TestAPI(unittest.TestCase):
    client = TestClient(main.app)

    def configure(self, **env):
        with patch.dict(os.environ, env, clear=True):
            settings = main.load_settings()
        override = patch.object(main, "settings", settings)
        override.start()
        self.addCleanup(override.stop)

    def setUp(self):
        self.configure(OPENAI_VOICE_API="realtime")

    def test_no_key(self):
        self.assertFalse(self.client.get("/api/status").json()["ready"])
        r = self.client.post("/api/tools/advice", json={"mode":"面接","query":"質問"})
        self.assertEqual(r.status_code, 503)

    @patch.object(main, "request")
    def test_offer(self, request):
        request.return_value = httpx.Response(200, text="answer")
        r = self.client.post("/api/connect", json={"mode":"営業","sdp":"offer"})
        self.assertEqual(r.text, "answer")
        config = json.loads(request.call_args.kwargs["files"]["session"][1])
        self.assertEqual([t["name"] for t in config["tools"]], ["advice","search"])

        self.assertEqual(config["audio"]["input"]["transcription"]["language"], "ja")

    @patch.object(main, "request")
    def test_gpt_transcribe_session(self, request):
        self.configure(OPENAI_VOICE_API="realtime", REALTIME_MODEL="gpt-realtime-2.1", TRANSCRIBE_MODEL="gpt-transcribe")
        request.return_value = httpx.Response(200, text="answer")
        self.client.post("/api/connect", json={"mode":"営業", "sdp":"offer"})
        config = json.loads(request.call_args.kwargs["files"]["session"][1])
        self.assertEqual(config["model"], "gpt-realtime-2.1")
        audio = config["audio"]["input"]
        self.assertEqual(audio["transcription"], {"model":"gpt-transcribe","languages":["ja"]})
        self.assertTrue(audio["turn_detection"]["create_response"])

    @patch.object(main, "request")
    def test_tools(self, request):
        data = {"mode":"営業","query":"CRM","context":"非公開の会話"}
        part = {"type":"output_text","text":"検索結果","annotations":[
            {"type":"url_citation","title":"出典","url":"https://example.org"}]}
        output = {"output":[{"type":"message","content":[part]}]}
        request.return_value = httpx.Response(200,json=output)
        r = self.client.post("/api/tools/search",json=data)
        self.assertEqual(r.json()["sources"]["https://example.org"],"出典")
        self.assertEqual(request.call_args.kwargs["json"]["input"],"CRM")
        part["text"] = '{"line":"提案","points":[]}'
        request.return_value = httpx.Response(200,json=output)
        r = self.client.post("/api/tools/advice",json=data)
        self.assertEqual(r.json()["line"],"提案")
        self.assertIn(data["context"],request.call_args.kwargs["json"]["input"])

    @patch.object(httpx.AsyncClient, "post")
    def test_invalid_settings_do_not_send(self, post):
        for provider, endpoint in [("other", ""), ("azure", ""), ("azure", "http://example.org")]:
            with self.subTest(provider=provider, endpoint=endpoint):
                self.configure(AI_PROVIDER=provider, OPENAI_API_KEY="unused",
                               AZURE_OPENAI_ENDPOINT=endpoint, AZURE_OPENAI_API_KEY="unused",
                               AZURE_TOOL_DEPLOYMENT="tools", AZURE_REALTIME_DEPLOYMENT="voice",
                               AZURE_TRANSCRIBE_DEPLOYMENT="text")
                self.assertFalse(self.client.get("/api/status").json()["ready"])
                resp = self.client.post("/api/connect", json={"mode":"営業","sdp":"offer"})
                self.assertEqual(resp.status_code, 503)
        post.assert_not_called()

    @patch.object(httpx.AsyncClient, "post")
    def test_azure_routing(self, post):
        base = "https://test.openai.azure.com/openai/v1"
        self.configure(AI_PROVIDER="azure", OPENAI_API_KEY="unused",
                       AZURE_OPENAI_ENDPOINT=base + "/", AZURE_OPENAI_API_KEY="azure-key",
                       AZURE_REALTIME_DEPLOYMENT="voice", AZURE_TOOL_DEPLOYMENT="tools",
                       AZURE_TRANSCRIBE_DEPLOYMENT="speech")
        status = self.client.get("/api/status")
        self.assertTrue(status.json()["ready"])
        self.assertEqual(status.json()["provider"], "azure")
        self.assertNotIn("azure-key", status.text)
        req = httpx.Request("POST", base)
        output = {"output":[{"type":"message","content":[
            {"type":"output_text","text":'{"line":"提案","points":[]}'}]}]}
        post.side_effect = [
            httpx.Response(200, request=req, json={"value":"temporary"}),
            httpx.Response(200, request=req, text="answer"),
            httpx.Response(200, request=req, json=output),
            httpx.Response(200, request=req, json=output),
        ]
        response = self.client.post("/api/connect", json={"mode":"営業","sdp":"offer"})
        self.assertEqual(response.text, "answer")
        secret, call = post.call_args_list
        self.assertEqual(secret.args[0], base + "/realtime/client_secrets")
        self.assertEqual(secret.kwargs["headers"], {"api-key":"azure-key"})
        session = secret.kwargs["json"]["session"]
        self.assertEqual(session["model"], "voice")
        self.assertEqual(session["audio"]["input"]["transcription"]["model"], "speech")
        self.assertEqual(call.args[0], base + "/realtime/calls")
        self.assertEqual(call.kwargs["headers"], {"Authorization":"Bearer temporary",
                                                 "Content-Type":"application/sdp"})
        self.assertEqual(call.kwargs["content"], "offer")
        for tool in ("advice", "search"):
            r = self.client.post("/api/tools/"+tool, json={"mode":"面接","query":"質問"})
            self.assertEqual(r.status_code, 200)
            self.assertEqual(post.call_args.args[0], base + "/responses")
            self.assertEqual(post.call_args.kwargs["headers"], {"api-key":"azure-key"})
            self.assertEqual(post.call_args.kwargs["json"]["model"], "tools")

    @patch.object(httpx.AsyncClient, "post")
    def test_openai_realtime(self, post):
        self.configure(OPENAI_VOICE_API="realtime", OPENAI_API_KEY="openai-key", AZURE_OPENAI_API_KEY="unused")
        url = "https://api.openai.com/v1/realtime/calls"
        post.return_value = httpx.Response(200, request=httpx.Request("POST", url), text="answer")
        response = self.client.post("/api/connect", json={"mode":"営業","sdp":"offer"})
        self.assertEqual(response.text, "answer")
        self.assertEqual(post.call_args.args[0], url)
        self.assertEqual(post.call_args.kwargs["headers"], {"Authorization":"Bearer openai-key"})
        self.assertIn("session", post.call_args.kwargs["files"])

    @patch.object(httpx.AsyncClient, "post")
    def test_live_default(self, post):
        self.configure(OPENAI_API_KEY="private-key", REALTIME_MODEL="gpt-realtime-2.1")
        url = "https://api.openai.com/v1/live/sessions"
        post.return_value = httpx.Response(200, request=httpx.Request("POST", url),
            json={"session":{"id":"private-id"}, "transport":{"type":"webrtc","sdp":"answer"}})
        status = self.client.get("/api/status").json()
        self.assertEqual(status["voiceApi"], "live")
        self.assertNotIn("private-key", str(status))
        resp = self.client.post("/api/connect", json={"mode":"面接","sdp":"offer","voiceApi":"live"})
        self.assertEqual(resp.text, "answer")
        self.assertEqual(post.call_args.args[0], url)
        self.assertEqual(post.call_args.kwargs["headers"], {"Authorization":"Bearer private-key"})
        payload = post.call_args.kwargs["json"]
        self.assertEqual(payload["transport"], {"type":"webrtc","sdp":"offer"})
        self.assertEqual(payload["session"]["model"], "gpt-live-1.1")
        self.assertIn("面接官だけ", payload["session"]["instructions"])
        self.assertFalse(payload["session"]["store"])
        self.assertNotIn("audio", payload["session"])

    @patch.object(main, "request")
    def test_live_bad_answer_and_stale_ui(self, request):
        self.configure(OPENAI_API_KEY="key", LIVE_MODEL="gpt-live-1.2")
        data = {"mode":"営業","sdp":"offer","voiceApi":"realtime"}
        self.assertEqual(self.client.post("/api/connect",json=data).status_code,409)
        request.assert_not_called()
        request.return_value = httpx.Response(200,json={})
        data["voiceApi"] = "live"
        self.assertEqual(self.client.post("/api/connect",json=data).status_code,502)
        self.assertEqual(request.call_args.kwargs["json"]["session"]["model"],"gpt-live-1.2")

    @patch.object(main.speakers, "embedding", return_value=[0.0, 1.0])
    def test_speaker_audio_is_bounded_and_not_sent_to_openai(self, embedding):
        headers = {"Content-Type":"application/octet-stream"}
        with patch.object(main, "request") as remote:
            for size, expected in [(100,422),(24001,422),(160002,413),(32000,200)]:
                response = self.client.post("/api/speaker", headers=headers, content=bytes(size))
                self.assertEqual(response.status_code, expected)
            self.assertEqual(response.json(), {"vector":[0.0,1.0]})
            remote.assert_not_called()
            embedding.assert_called_once()

    def test_no_identity_for_silence(self):
        self.assertIsNone(main.speakers.embedding(bytes(48000)))

    @patch.object(main, "request")
    def test_live_multi_speaker_instructions(self, request):
        self.configure(OPENAI_API_KEY="key")
        request.return_value = httpx.Response(200, json={"transport":{"sdp":"answer"}})
        for mode, role, excluded in [("営業", "営業担当者", "面接官"), ("面接", "面接官だけ", "顧客")]:
            with self.subTest(mode=mode):
                response = self.client.post("/api/connect", json={"mode":mode, "sdp":"offer"})
                self.assertEqual(response.status_code, 200)
                session = request.call_args.kwargs["json"]["session"]
                specific = ("本人が話している間", "未回答の質問") if mode == "営業" else ("話者ラベルなし", "短い質問文")
                for phrase in (role, "2人以上", "第三者", "会話全体", "話者が不明", "繰り返さない", *specific):
                    self.assertIn(phrase, session["instructions"])
                self.assertNotIn(excluded, session["instructions"])
                self.assertEqual(session["speech_eagerness"], "high")

    @patch.object(main, "request")
    def test_interviewer_advice_and_realtime(self, request):
        request.return_value = httpx.Response(200,text="answer")
        self.client.post("/api/connect",json={"mode":"面接","sdp":"offer"})
        session = json.loads(request.call_args.kwargs["files"]["session"][1])
        self.assertIn("面接官", session["instructions"])
        self.assertEqual([t["name"] for t in session["tools"]], ["advice"])
        part = {"type":"output_text","text":'{"line":"何を工夫しましたか？","points":[]}'}
        request.return_value = httpx.Response(200,json={"output":[{"type":"message","content":[part]}]})
        r = self.client.post("/api/tools/advice",json={"mode":"面接","query":"業務を改善しました"})
        self.assertEqual(r.status_code,200)
        prompt = request.call_args.kwargs["json"]["instructions"]
        self.assertIn("面接官が次に聞く", prompt)
        self.assertIn("話者ラベルなし", prompt)
        self.assertNotIn("回答候補を最優先", prompt)

    @patch.object(main, "request")
    def test_periodic_interview_analysis(self, request):
        self.configure(OPENAI_API_KEY="key", TOOL_MODEL="other")
        part = {"type":"output_text","text":'{"line":"どう測りましたか？","reason":"効果を確認"}'}
        request.return_value = httpx.Response(200,json={"output":[{"type":"message","content":[part]}]})
        data = {"context":"課題は", "addition":"時間がかかり", "recent":["いつの話ですか？"]}
        response = self.client.post("/api/interview/analyze", json=data)
        self.assertEqual(response.json()["line"], "どう測りましたか？")
        self.assertEqual(request.call_args.args[0],"responses")
        payload = request.call_args.kwargs["json"]
        self.assertEqual(payload["model"],"gpt-6.2")
        self.assertFalse(payload["store"])
        self.assertEqual(json.loads(payload["input"]),data)
        self.assertIn("面接官だけ",payload["instructions"])
        self.assertTrue(payload["text"]["format"]["strict"])

    @patch.object(main, "request")
    def test_periodic_analysis_guards(self, request):
        data = {"context":"","addition":"発言","recent":[]}
        url = "/api/interview/analyze"
        self.assertEqual(self.client.post(url,json=data).status_code,409)
        self.configure(OPENAI_API_KEY="key")
        self.assertEqual(self.client.post(url,json={**data,"addition":" "}).json()["line"],"")
        self.assertEqual(self.client.post(url,json={**data,"addition":"a"*6001}).status_code,422)
        request.assert_not_called()
        request.return_value = httpx.Response(200,json={"output":[]})
        self.assertEqual(self.client.post(url,json=data).status_code,502)
