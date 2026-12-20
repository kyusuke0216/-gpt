import json
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backend import main


class TestAPI(unittest.TestCase):
    client = TestClient(main.app)

    @patch.object(main, "key", "")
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
