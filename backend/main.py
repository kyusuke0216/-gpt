import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

app = FastAPI()



@dataclass(frozen=True)
class Settings:
    provider: str
    url: str
    key: str = field(repr=False)
    model: str
    realtime: str
    transcribe: str
    error: str = ""
    voice_api: str = "realtime"


def load_settings():
    provider = os.getenv("AI_PROVIDER", "openai").strip().lower()
    if provider == "openai":
        key = os.getenv("OPENAI_API_KEY", "").strip()
        api = (os.getenv("OPENAI_VOICE_API") or "live").strip().lower()
        error = "" if key else "OPENAI_API_KEY が未設定です"
        if api not in {"live", "realtime"}:
            error = "OPENAI_VOICE_API は live または realtime を指定してください"
        if api == "live":
            voice = os.getenv("LIVE_MODEL") or "gpt-live-1.1"
            transcribe = ""
        else:
            voice = os.getenv("REALTIME_MODEL") or "gpt-realtime"
            transcribe = os.getenv("TRANSCRIBE_MODEL") or "gpt-4o-mini-transcribe"
        return Settings(provider, "https://api.openai.com/v1", key,
                        os.getenv("TOOL_MODEL") or "gpt-6.2", voice, transcribe, error, api)
    if provider != "azure":
        return Settings("invalid", "", "", "", "", "", "AI_PROVIDER は openai または azure を指定してください")

    names = ("AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_TOOL_DEPLOYMENT",
             "AZURE_REALTIME_DEPLOYMENT", "AZURE_TRANSCRIBE_DEPLOYMENT")
    values = {name: os.getenv(name, "").strip() for name in names}
    endpoint, key, model, realtime, transcribe = values.values()
    endpoint = endpoint.rstrip("/").removesuffix("/openai/v1")
    missing = [k for k, v in values.items() if not v]
    error = ""
    if missing:
        error = "未設定の項目 " + "、".join(missing)
    elif not re.fullmatch(r"https://[a-zA-Z0-9.-]+(:[0-9]+)?", endpoint):
        error = "AZURE_OPENAI_ENDPOINT に HTTPS のリソース URL を指定してください"
    return Settings(provider, endpoint + "/openai/v1", key, model, realtime, transcribe, error)


settings = load_settings()


@app.get("/api/status")
def status():
    return dict(voiceApi=settings.voice_api, ready=not settings.error, provider=settings.provider, model=settings.model,
                realtime=settings.realtime, transcribe=settings.transcribe, error=settings.error)


async def request(path, *, token=None, **kwargs):
    if settings.error:
        raise HTTPException(503, settings.error)
    if token:
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/sdp"}
    elif settings.provider == "azure":
        headers = {"api-key": settings.key}
    else:
        headers = {"Authorization": f"Bearer {settings.key}"}
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.post(f"{settings.url}/{path}", headers=headers, **kwargs)
            response.raise_for_status()
            return response
    except httpx.HTTPStatusError as exc:
        raise HTTPException(502, f"{settings.provider} API エラー ({exc.response.status_code})。モデル、デプロイ名と利用権限を確認してください。")
    except httpx.RequestError:
        raise HTTPException(502, f"{settings.provider} API に接続できません")


PROMPTS = Path(__file__).with_name("prompts")


def interview_instructions() -> str:
    return (PROMPTS / "interview.txt").read_text(encoding="utf-8").strip()


class Offer(BaseModel):
    mode: Literal["面接"] = "面接"
    voiceApi: Literal["live", "realtime"] | None = None
    sdp: str = Field(min_length=1, max_length=100000)


@app.post("/api/connect", response_class=PlainTextResponse)
async def connect(data: Offer):
    if data.voiceApi and data.voiceApi != settings.voice_api:
        raise HTTPException(409, "音声設定が変更されました。画面を再読み込みしてください")
    if settings.voice_api == "live":
        session = {
            "model": settings.realtime,
            "store": False,
            "instructions": "面接の文字起こし専用です。会話には参加せず、質問、助言、発話、委任を行わないでください。",
        }
        result = await request("live/sessions", json={
            "session": session, "transport": {"type": "webrtc", "sdp": data.sdp}
        })
        try:
            sdp = result.json()["transport"]["sdp"]
            if not isinstance(sdp, str) or not sdp.strip():
                raise ValueError()
            return sdp
        except (ValueError, KeyError, TypeError):
            raise HTTPException(502, "GPT-Live の音声接続情報が不正です")
    transcription = {"model": settings.transcribe}
    if settings.transcribe in {"gpt-transcribe", "gpt-live-transcribe"}:
        transcription["languages"] = ["ja"]
    else:
        transcription["language"] = "ja"
    session = {
        "type":"realtime", "model":settings.realtime, "output_modalities":["text"],
        "audio":{"input":{"transcription":transcription,
                          "turn_detection":{"type":"server_vad","silence_duration_ms":900,"create_response":False}}}
    }
    if settings.provider == "azure":
        secret = await request("realtime/client_secrets", json={"session": session})
        token = secret.json().get("value")
        if not token:
            raise HTTPException(502, "Azure Realtime の一時トークンを取得できません")
        answer = await request("realtime/calls", token=token, content=data.sdp)
        return answer.text
    answer = await request("realtime/calls", files={
        "sdp":(None,data.sdp,"application/sdp"),
        "session":(None,json.dumps(session),"application/json")
    })
    return answer.text


def strings(**fields):
    return {"type":"object","properties":fields,"required":list(fields),"additionalProperties":False}


string = {"type":"string"}


class Topic(BaseModel):
    label: str = Field(min_length=1, max_length=80)
    done: bool


class Reference(BaseModel):
    title: str = Field(max_length=80)
    body: str = Field(max_length=1000)


class InterviewWindow(BaseModel):
    context: str = Field(max_length=6000)
    addition: str = Field(min_length=1, max_length=6000)
    recent: list[str] = Field(max_length=10)
    checklist: list[Topic] = Field(min_length=1, max_length=20)
    references: list[Reference] = Field(max_length=3)


class Confirmation(BaseModel):
    index: int
    quote: str = Field(min_length=1, max_length=200)


class Decision(BaseModel):
    line: str = Field(max_length=200)
    reason: str = Field(max_length=200)
    confirmed: list[Confirmation]


@app.post("/api/interview/analyze")
async def analyze_interview(data: InterviewWindow):
    if not data.addition.strip() or any(len(text) > 300 for text in data.recent):
        raise HTTPException(422, "発言または過去の質問を確認してください")
    schema = strings(line=string, reason=string, confirmed={
        "type": "array", "items": strings(index={"type": "integer"}, quote=string)
    })
    payload = {
        "model": settings.model, "store": False,
        "instructions": interview_instructions(),
        "input": data.model_dump_json(),
        "text": {"format": {"type": "json_schema", "name": "interview_navigation",
                            "strict": True, "schema": schema}}
    }
    response = await request("responses", json=payload)
    try:
        output = "".join(part["text"] for item in response.json()["output"]
                         if item["type"] == "message" for part in item["content"]
                         if part["type"] == "output_text")
        decision = Decision.model_validate_json(output)
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(502, "面接の分析結果を取得できませんでした")
    transcript = data.context + data.addition
    # Discard citations that occur only in a question, even if the model
    # omitted the question mark from the quoted fragment.
    statements = [sentence for sentence in re.split(r"(?<=[。！？!?])|\n", transcript)
                  if not sentence.rstrip().endswith(("？", "?", "ですか", "ますか", "ください。"))]
    verified = {}
    for item in decision.confirmed:
        quote = item.quote.strip()
        if (0 <= item.index < len(data.checklist) and not data.checklist[item.index].done
                and quote and any(quote in sentence for sentence in statements)):
            verified[item.index] = item
    decision.confirmed = list(verified.values())
    return decision
