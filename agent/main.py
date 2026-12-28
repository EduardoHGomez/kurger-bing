"""One process owns its active sockets. Durable interview state lives in the API."""

import asyncio
import logging
import os
from contextlib import suppress
from typing import Literal
from uuid import UUID

import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket
from openai import InvalidWebhookSignatureError
from pydantic import BaseModel, Field
from starlette.requests import HTTPConnection

from . import live, phone, search
from .client import api
from .judge import evaluate
from .middleware import before_agent
from .voice import Interview, drain_max, live_model, negotiate

load_dotenv()
app = FastAPI(title="Sazón · Voice", openapi_url=None)
running = {}
phone_calls = {}
log = logging.getLogger("uvicorn.error")


async def authorize(req: HTTPConnection):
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
    live.publish("saved", conversation_id=cid, application_id=aid)
    # The result is already saved, so a failure here only affects search.
    try:
        await search.index(aid)
    except Exception as exc:
        log.warning("Not added to search: %s", type(exc).__name__)


async def monitor(interview, ws, stop):
    try:
        await interview.run(ws, stop)
    except Exception as exc:
        log.error("Voice connection interrupted: %s", type(exc).__name__)
    finally:
        live.publish(**live_calls())
        try:
            await interview.save_recording()
        except Exception as exc:
            log.warning("Recording not saved: %s", type(exc).__name__)
        try:
            await finish(interview.aid, interview.cid)
        finally:
            running.pop(interview.cid, None)


async def release(aid):
    """Close this person's older phone call. OpenAI can report a hang-up a minute late."""
    for c in await api("GET", f"/applications/{aid}/conversations"):
        if c["ended_at"]:
            continue
        if c["id"] not in running:
            await finish(aid, c["id"])  # Left open by a restart.
        elif running[c["id"]][1].phone:
            stop, _, task = running[c["id"]]
            stop.set()
            await asyncio.wait({task}, timeout=20)


async def answer(call_id, number):
    """Take one phone call from ringing to the finished assessment."""
    cid = None
    try:
        if len(phone_calls) > phone.max_calls:
            return await phone.control(call_id, "reject", status_code=486)
        try:
            aid = (await api("POST", "/calls", json={"phone_number": number}))["id"]
            await release(aid)
            ctx = await before_agent(aid)
            cid = (
                await api(
                    "POST",
                    f"/applications/{aid}/conversations",
                    params={"model": phone.model},
                )
            )["id"]
            ws = await phone.answer(call_id, ctx)
        except Exception as exc:
            log.warning("Phone call not answered: %s", type(exc).__name__)
            if cid:
                await api(
                    "POST",
                    f"/conversations/{cid}/complete",
                    json={"summary": "Voice connection failed."},
                )
            # The call may already be accepted, so try both.
            for action, body in (("reject", {"status_code": 486}), ("hangup", {})):
                with suppress(httpx.HTTPError):
                    await phone.control(call_id, action, **body)
            return
        stop = asyncio.Event()
        interview = Interview(aid, cid, False, phone=True)
        running[cid] = (stop, interview, asyncio.current_task())
        live.publish(**live_calls())
        assessment = asyncio.create_task(monitor(interview, ws, stop))
        await interview.drained.wait()
        with suppress(httpx.HTTPError):
            await phone.control(call_id, "hangup")
        await assessment
    finally:
        phone_calls.pop(call_id, None)


@app.post("/calls/incoming")
async def incoming(req: Request):
    if not os.getenv("OPENAI_WEBHOOK_SECRET"):
        raise HTTPException(503, "Set OPENAI_WEBHOOK_SECRET to take phone calls.")
    try:
        event = phone.verified(await req.body(), req.headers)
    except (InvalidWebhookSignatureError, ValueError) as exc:
        raise HTTPException(400, "Invalid signature") from exc
    if event["type"] == "realtime.call.incoming":
        call_id = event["data"]["call_id"]
        # OpenAI can deliver the same call twice. Reply at once and answer after.
        if call_id not in phone_calls:
            number = phone.caller(event["data"]["sip_headers"])
            phone_calls[call_id] = asyncio.create_task(answer(call_id, number))
    return {"ok": True}


@app.post("/sessions", dependencies=[Depends(authorize)])
async def start(offer: Offer):
    if not health()["configured"]:
        raise HTTPException(503, "Set OPENAI_API_KEY and restart the agent.")
    aid = str(offer.application_id)
    try:
        ctx = await before_agent(aid)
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
    live.publish(**live_calls())
    return {"conversation_id": cid, "sdp": sdp}


class Query(BaseModel):
    query: str = Field(min_length=2, max_length=200)


@app.post("/search", dependencies=[Depends(authorize)])
async def find(data: Query):
    try:
        return await search.search(data.query)
    except Exception as exc:
        log.warning("Search unavailable: %s", type(exc).__name__)
        raise HTTPException(502, "Search is unavailable. Please try again.") from exc


def live_calls():
    """Every call happening now, newest first."""
    return {
        "type": "calls",
        "calls": [
            {
                "conversation_id": cid,
                "application_id": interview.aid,
                "phone": interview.phone,
                "seconds": interview.offset() // 1000,
                "speaking": interview.speaking,
            }
            for cid, (_, interview, _) in reversed(running.items())
            if not interview.drained.is_set()
        ],
    }


@app.websocket("/live")
async def updates(ws: WebSocket, _=Depends(authorize)):
    """Pushes live words, calls that start or end, and what was just saved."""
    await live.serve(ws, live_calls)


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
