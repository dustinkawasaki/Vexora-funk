import os
import secrets
from typing import Literal

import httpx
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="VEXORA AI", version="0.1.0", docs_url=None, redoc_url=None)

BOT_KEY = os.getenv("BOT_API_KEY", "")
SECURITY_KEY = os.getenv("SECURITY_API_KEY", "")
OLLAMA_URL = os.getenv("OLLAMA_BASE_URL", "http://ollama:11434").rstrip("/")
MODEL = os.getenv("OLLAMA_MODEL", "qwen2.5:3b")
MAX_MESSAGE = int(os.getenv("MAX_MESSAGE_CHARS", "4000"))

POLICIES = {
    "bot": (
        "You are VEXORA AI supporting VEXORA Bot. Help with Discord bot usage, "
        "moderation workflows, and general questions. Do not claim to execute actions. "
        "Never reveal secrets, credentials, or data belonging to VEXORA Security."
    ),
    "security": (
        "You are VEXORA AI supporting VEXORA Security. Focus on defensive security, "
        "safe system diagnostics, and general medical education. You have no camera, "
        "sensor, alarm, or medical-device access in this version. Never claim to inspect "
        "or control a device. For urgent medical concerns, direct the user to an adult "
        "and qualified medical/emergency help. Do not diagnose."
    ),
}


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)


class ChatResponse(BaseModel):
    client: Literal["bot", "security"]
    model: str
    reply: str


def authenticate(client: str, supplied_key: str | None) -> None:
    expected = BOT_KEY if client == "bot" else SECURITY_KEY if client == "security" else ""
    if not expected or not supplied_key or not secrets.compare_digest(expected, supplied_key):
        raise HTTPException(status_code=401, detail="unauthorized")


@app.get("/health")
async def health():
    return {"service": "VEXORA AI", "status": "ok", "model": MODEL}


@app.post("/v1/chat", response_model=ChatResponse)
async def chat(
    body: ChatRequest,
    x_vexora_client: str = Header(default=""),
    x_vexora_api_key: str | None = Header(default=None),
):
    if len(body.message) > MAX_MESSAGE:
        raise HTTPException(status_code=413, detail="message_too_large")
    authenticate(x_vexora_client, x_vexora_api_key)

    payload = {
        "model": MODEL,
        "stream": False,
        "messages": [
            {"role": "system", "content": POLICIES[x_vexora_client]},
            {"role": "user", "content": body.message},
        ],
        "options": {"temperature": 0.4},
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0)) as client:
            response = await client.post(f"{OLLAMA_URL}/api/chat", json=payload)
            response.raise_for_status()
            data = response.json()
    except httpx.TimeoutException:
        raise HTTPException(status_code=504, detail="model_timeout")
    except httpx.HTTPError:
        raise HTTPException(status_code=503, detail="model_unavailable")

    reply = data.get("message", {}).get("content", "")
    if not isinstance(reply, str) or not reply:
        raise HTTPException(status_code=502, detail="empty_model_response")
    return ChatResponse(client=x_vexora_client, model=MODEL, reply=reply)
