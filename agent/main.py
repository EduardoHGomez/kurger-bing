"""One process owns its active sockets. Durable interview state lives in the API."""

import asyncio
import logging
import os
from typing import Literal
from uuid import UUID

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from .client import api
from .judge import evaluate
from .middleware import context
from .voice import Interview, drain_max, live_model, negotiate

load_dotenv()
app = FastAPI(title="Sazón · Voice")
running = {}
log = logging.getLogger("uvicorn.error")


async def authorize(req: Request):
    async with httpx.AsyncClient(base_url=os.environ["BACKEND_URL"]) as c:
        r = await c.get("/auth/me", cookies={"sazon": req.cookies.get("sazon", "")})
        if r.status_code != 200:
            raise HTTPException(401, "Sign in to start a session")


@app.get("/health")
def health():
    return {
        "configured": bool(os.getenv("OPENAI_API_KEY")),
        "model": os.getenv("VOICE_MODEL", "gpt-realtime-2.1"),
        "voice": os.getenv("VOICE_NAME", "shimmer"),
    }


class Offer(BaseModel):
    application_id: UUID
    model: Literal["gpt-live-1.2", "gpt-realtime-2.1"]
    sdp: str = Field(min_length=1, max_length=65536)


async def finish(aid, cid):
    result = {"summary": "Manual review required. No verified summary is available."}
    try:
        details = (await api("GET", f"/applications/{aid}"))["details"]
        history = await api("GET", f"/applications/{aid}/conversations")
        turns = [
            t
            for c in reversed(history)
            for t in sorted(c["transcript"], key=lambda t: t["ms"])
            if t["speaker"] != "tool"
        ]
        if turns:
            result = await evaluate(details, turns)
    except Exception as exc:
        log.warning("Evaluation unavailable: %s", type(exc).__name__)
    await api("POST", f"/conversations/{cid}/complete", json=result)


async def monitor(interview, ws, stop):
    try:
        await interview.run(ws, stop)
    except Exception as exc:
        log.error("Voice connection interrupted: %s", type(exc).__name__)
    finally:
        try:
            await finish(interview.aid, interview.cid)
        finally:
            running.pop(interview.cid, None)


@app.post("/sessions", dependencies=[Depends(authorize)])
async def start(offer: Offer):
    if not health()["configured"]:
        raise HTTPException(503, "Set OPENAI_API_KEY and restart the agent.")
    aid = str(offer.application_id)
    try:
        ctx = await context(aid)
        cid = (
            await api(
                "POST",
                f"/applications/{aid}/conversations",
                params={"model": offer.model},
            )
        )["id"]
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            exc.response.status_code, "Application unavailable or already active"
        ) from exc
    try:
        sdp, ws = await negotiate(offer.model, offer.sdp, ctx)
    except Exception as exc:
        await api(
            "POST",
            f"/conversations/{cid}/complete",
            json={"summary": "Voice connection failed."},
        )
        log.warning(
            "Voice provider connection failed: %s",
            getattr(getattr(exc, "response", None), "status_code", type(exc).__name__),
        )
        raise HTTPException(
            502, "Could not connect to OpenAI. Check model access, credits and API key."
        ) from exc
    stop = asyncio.Event()
    interview = Interview(aid, cid, offer.model == live_model)
    running[cid] = (
        stop,
        interview,
        asyncio.create_task(monitor(interview, ws, stop)),
    )
    return {"conversation_id": cid, "sdp": sdp}


@app.delete("/sessions/{cid}", dependencies=[Depends(authorize)])
async def end(cid: UUID):
    if entry := running.get(str(cid)):
        stop, interview, _ = entry
        stop.set()
        # The browser keeps the call open until this returns, so the last answer
        # can still be transcribed. The assessment continues in the background.
        try:
            await asyncio.wait_for(interview.drained.wait(), drain_max + 3)
        except TimeoutError:
            log.warning("Voice session did not drain in time")
    return {"closing": True}
