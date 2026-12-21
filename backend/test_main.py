import json
import os
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import main


window = dict(context="", addition="前職では開発を担当しました。", recent=[],
              checklist=[dict(label="経験",done=False), dict(label="成果",done=False)],
              references=[dict(title="ヒント",body="成果を確認しましょう")])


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
        r = self.client.post("/api/interview/analyze", json=window)
        self.assertEqual(r.status_code, 503)

    @patch.object(main, "request")
    def test_offer(self, request):
        request.return_value = httpx.Response(200, text="answer")
        r = self.client.post("/api/connect", json={"mode":"面接","sdp":"offer"})
        self.assertEqual(r.text, "answer")
        config = json.loads(request.call_args.kwargs["files"]["session"][1])
        self.assertNotIn("tools", config)

        self.assertEqual(config["audio"]["input"]["transcription"]["language"], "ja")

    @patch.object(main, "request")
    def test_gpt_transcribe_session(self, request):
        self.configure(OPENAI_VOICE_API="realtime", REALTIME_MODEL="gpt-realtime-2.1", TRANSCRIBE_MODEL="gpt-transcribe")
        request.return_value = httpx.Response(200, text="answer")
        self.client.post("/api/connect", json={"mode":"面接", "sdp":"offer"})
        config = json.loads(request.call_args.kwargs["files"]["session"][1])
        self.assertEqual(config["model"], "gpt-realtime-2.1")
        audio = config["audio"]["input"]
        self.assertEqual(audio["transcription"], {"model":"gpt-transcribe","languages":["ja"]})
        self.assertFalse(audio["turn_detection"]["create_response"])

    @patch.object(main, "request")
    def test_interview_only(self, request):
        r = self.client.post("/api/connect", json={"mode":"営業","sdp":"offer"})
        self.assertEqual(r.status_code, 422)
        request.assert_not_called()

    @patch.object(httpx.AsyncClient, "post")
    def test_invalid_settings_do_not_send(self, post):
        for provider, endpoint in [("other", ""), ("azure", ""), ("azure", "http://example.org")]:
            with self.subTest(provider=provider, endpoint=endpoint):
                self.configure(AI_PROVIDER=provider, OPENAI_API_KEY="unused",
                               AZURE_OPENAI_ENDPOINT=endpoint, AZURE_OPENAI_API_KEY="unused",
                               AZURE_TOOL_DEPLOYMENT="tools", AZURE_REALTIME_DEPLOYMENT="voice",
                               AZURE_TRANSCRIBE_DEPLOYMENT="text")
                self.assertFalse(self.client.get("/api/status").json()["ready"])
                resp = self.client.post("/api/connect", json={"mode":"面接","sdp":"offer"})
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
            {"type":"output_text","text":'{"line":"提案","reason":"","confirmed":[]}'}]}]}
        post.side_effect = [
            httpx.Response(200, request=req, json={"value":"temporary"}),
            httpx.Response(200, request=req, text="answer"),
            httpx.Response(200, request=req, json=output),
            httpx.Response(200, request=req, json=output),
        ]
        response = self.client.post("/api/connect", json={"mode":"面接","sdp":"offer"})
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
        r = self.client.post("/api/interview/analyze", json=window)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(post.call_args.args[0], base + "/responses")
        self.assertEqual(post.call_args.kwargs["headers"], {"api-key":"azure-key"})
        self.assertEqual(post.call_args.kwargs["json"]["model"], "tools")

    @patch.object(httpx.AsyncClient, "post")
    def test_openai_realtime(self, post):
        self.configure(OPENAI_VOICE_API="realtime", OPENAI_API_KEY="openai-key", AZURE_OPENAI_API_KEY="unused")
        url = "https://api.openai.com/v1/realtime/calls"
        post.return_value = httpx.Response(200, request=httpx.Request("POST", url), text="answer")
        response = self.client.post("/api/connect", json={"mode":"面接","sdp":"offer"})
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
        self.assertIn("文字起こし専用", payload["session"]["instructions"])
        self.assertFalse(payload["session"]["store"])
        self.assertNotIn("audio", payload["session"])

    @patch.object(main, "request")
    def test_live_bad_answer_and_stale_ui(self, request):
        self.configure(OPENAI_API_KEY="key", LIVE_MODEL="gpt-live-1.2")
        data = {"mode":"面接","sdp":"offer","voiceApi":"realtime"}
        self.assertEqual(self.client.post("/api/connect",json=data).status_code,409)
        request.assert_not_called()
        request.return_value = httpx.Response(200,json={})
        data["voiceApi"] = "live"
        self.assertEqual(self.client.post("/api/connect",json=data).status_code,502)
        self.assertEqual(request.call_args.kwargs["json"]["session"]["model"],"gpt-live-1.2")

    @patch.object(main, "request")
    def test_single_analysis_checks_evidence(self, request):
        self.configure(OPENAI_API_KEY="private")
        valid = dict(index=0, quote="前職では開発を担当しました")
        result = dict(line="", reason="", confirmed=[
            valid, valid, dict(index=-1,quote="前職"), dict(index=2,quote="前職"),
            dict(index=1,quote="成果を確認しましょう"), dict(index=1,quote="売上が倍増した"),
            dict(index=1,quote="成果は")])
        request.return_value = httpx.Response(200,json={"output":[{"type":"message","content":[
            {"type":"output_text","text":json.dumps(result)}]}]})
        response = self.client.post("/api/interview/analyze",json={**window,"context":"成果は？"})
        self.assertEqual(response.json(),dict(line="", reason="", confirmed=[valid]))
        request.assert_awaited_once()
        payload = request.call_args.kwargs["json"]
        self.assertEqual(payload["model"],"gpt-6.2")
        self.assertEqual(json.loads(payload["input"])["references"],window["references"])
        self.assertFalse(payload["store"])

    @patch.object(main, "request")
    def test_bad_response_and_limits(self, request):
        for extra in [dict(addition=" "),dict(checklist=[]),dict(references=window["references"]*4)]:
            r = self.client.post("/api/interview/analyze",json={**window,**extra})
            self.assertEqual(r.status_code,422)
        request.assert_not_called()
        request.return_value = httpx.Response(200,json={"output":[]})
        self.assertEqual(self.client.post("/api/interview/analyze",json=window).status_code,502)
