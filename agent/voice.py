"""OpenAI session negotiation and server-side event handling for both modes."""

import asyncio
import json
import logging
import os
import time
from pathlib import Path
from urllib.parse import urlparse

import httpx
import websockets

from .client import api
from .tools.collect_information import fields, save
from .tools.update_information import update
from .tools.verify_licence import verify
from .tools.withdraw_application import withdraw

root = Path(__file__).parent
live_model = "gpt-live-1.2"
log = logging.getLogger("uvicorn.error")
# After hang-up, listen at least this long, and at most this long, for last words.
drain_min, drain_max = 1, 5


def function(name, description, props, required=()):
    return dict(
        type="function",
        name=name,
        description=description,
        strict=False,
        parameters=dict(
            type="object",
            properties=props,
            required=list(required),
            additionalProperties=False,
        ),
    )


tools = [
    function(
        "collect_information",
        "Save new answers right away. Omit unanswered fields. Dates YYYY-MM-DD.",
        fields,
    ),
    function("update_information", "Apply only an explicit correction.", fields),
    function(
        "verify_licence",
        "Classify the verbatim reply to ¿Tienes licencia de conducir vigente? Do not paraphrase.",
        {"answer": {"type": "string"}},
        ["answer"],
    ),
    function(
        "withdraw_application",
        "Only after explicit confirmation of withdrawal.",
        {"confirmed": {"type": "boolean"}},
        ["confirmed"],
    ),
]


def config(model, context):
    voice = (root / "prompts/voice.md").read_text()
    flow = (root / "skills/screening.md").read_text() + "\n" + context
    cfg = {
        "model": model,
        "instructions": voice + "\n" + flow,
        "audio": {"output": {"voice": os.getenv("VOICE_NAME", "shimmer")}},
    }
    if model == live_model:
        cfg["instructions"] += (
            "\nDelega en segundo plano cada dato nuevo y cada corrección al modelo de apoyo. Sigue con la próxima pregunta sin narrar la delegación."
        )
        cfg["input"] = [
            {
                "role": "developer",
                "content": [
                    {
                        "type": "input_text",
                        "text": "Saluda en español de inmediato y espera la respuesta.",
                    }
                ],
            }
        ]
        cfg["delegation"] = {
            "type": "responses",
            "responses": {
                "model": os.environ["DELEGATED_MODEL"],
                "instructions": "Apoya a Ana Sofía en silencio. Usa las herramientas y devuelve resultados breves.\n"
                + flow,
                "tools": tools,
                "parallel_tool_calls": False,
                "reasoning": {"effort": "medium"},
            },
        }
    else:
        cfg.update(
            type="realtime",
            tools=[{k: v for k, v in t.items() if k != "strict"} for t in tools],
            reasoning={"effort": "low"},
        )
        cfg["audio"]["input"] = {
            "transcription": {"model": "gpt-realtime-whisper"},
            "noise_reduction": {"type": "far_field"},
            "turn_detection": {
                "type": "server_vad",
                "threshold": 0.5,
                "prefix_padding_ms": 300,
                "silence_duration_ms": 500,
            },
        }
    return cfg


async def negotiate(model, sdp, ctx):
    headers = {"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]}
    cfg = config(model, ctx)
    async with httpx.AsyncClient(
        base_url="https://api.openai.com/v1/", headers=headers, timeout=25
    ) as c:
        if model == live_model:
            r = await c.post(
                "live/sessions",
                json={"session": cfg, "transport": {"type": "webrtc", "sdp": sdp}},
            )
            body = r.raise_for_status().json()
            answer = body["transport"]["sdp"]
            route = "live/sessions/" + body["session"]["id"] + "/attach"
        else:
            r = await c.post(
                "realtime/calls",
                files={
                    "sdp": (None, sdp, "application/sdp"),
                    "session": (None, json.dumps(cfg), "application/json"),
                },
            )
            answer = r.raise_for_status().text
            route = (
                "realtime?call_id="
                + urlparse(r.headers["location"]).path.split("/")[-1]
            )
    ws = await websockets.connect(
        "wss://api.openai.com/v1/" + route, additional_headers=headers, open_timeout=10
    )
    return answer, ws


class Interview:
    def __init__(self, aid, cid, live):
        self.aid, self.cid, self.live = aid, cid, live
        self.start = time.monotonic()
        self.starts = {}
        self.licence = None
        self.pending = {}
        self.results = {}
        self.fragment = None
        self.hearing = set()
        self.drained = asyncio.Event()

    def offset(self):
        return int((time.monotonic() - self.start) * 1000)

    async def record(self, speaker, text, ms, **tool):
        if text.strip():
            await api(
                "PATCH",
                f"/conversations/{self.cid}",
                json={"speaker": speaker, "text": text, "ms": ms, **tool},
            )

    async def flush(self):
        if self.fragment:
            await self.record(*self.fragment)
            self.fragment = None

    async def execute(self, name, args):
        if name == "verify_licence":
            value = verify(args["answer"])
            self.licence = {"yes": True, "no": False}.get(value)
            return {"result": value}
        if name == "withdraw_application":
            return await withdraw(self.aid, args.get("confirmed"))
        if name not in ("collect_information", "update_information"):
            return {"error": "Unknown tool"}
        if "has_license" in args and (
            self.licence is None or args["has_license"] is not self.licence
        ):
            return {"error": "Verify the current licence answer first"}
        op = save if name == "collect_information" else update
        result = await op(self.aid, self.cid, self.offset(), args)
        if "has_license" in args:
            self.licence = None
        return result

    async def event(self, msg, ws):
        e = msg["event"] if msg["type"] == "response.event" else msg
        kind = e["type"]
        if kind == "input_audio_buffer.speech_started":
            self.starts[e["item_id"]] = e.get("audio_start_ms", self.offset())
            self.hearing.add(e["item_id"])
        elif kind == "response.output_audio_transcript.delta":
            self.starts.setdefault(e["item_id"], self.offset())
        elif kind in (
            "session.input_transcript.delta",
            "session.output_transcript.delta",
        ):
            role = "candidate" if "input" in kind else "assistant"
            if self.fragment and self.fragment[0] != role:
                await self.flush()
            if not self.fragment:
                self.fragment = [role, "", e.get("start_ms", self.offset())]
            self.fragment[1] += e["delta"]
        elif kind in (
            "conversation.item.input_audio_transcription.completed",
            "response.output_audio_transcript.done",
        ):
            await self.record(
                "candidate" if kind.startswith("conversation") else "assistant",
                e.get("transcript", ""),
                self.starts.pop(e.get("item_id"), self.offset()),
            )
            self.hearing.discard(e.get("item_id"))
        elif kind == "conversation.item.input_audio_transcription.failed":
            self.starts.pop(e.get("item_id"), None)
            self.hearing.discard(e.get("item_id"))
        elif (
            kind == "response.output_item.done" and e["item"]["type"] == "function_call"
        ):
            self.pending.setdefault(
                e.get("response_id") or msg.get("delegation_id"), []
            ).append(e["item"])
        elif kind in ("response.completed", "response.done"):
            response = e["response"]
            calls = (
                self.pending.pop(response.get("id"), [])
                or self.pending.pop(msg.get("delegation_id"), [])
                or [
                    x
                    for x in response.get("output", [])
                    if x["type"] == "function_call"
                ]
            )
            if not calls:
                return
            await self.flush()
            for call in calls:
                key = call["call_id"]
                if key not in self.results:
                    ms, args = self.offset(), {}
                    try:
                        args = json.loads(call["arguments"])
                        result = await self.execute(call["name"], args)
                    except (
                        ValueError,
                        KeyError,
                        TypeError,
                        AttributeError,
                        httpx.HTTPError,
                    ):
                        result = {
                            "success": False,
                            "error": "Could not validate or save. Clarify the answer.",
                        }
                    self.results[key] = result
                    await self.record(
                        "tool",
                        call["name"],
                        ms,
                        args=args if isinstance(args, dict) else {},
                        result=result,
                    )
                item = {
                    "type": "function_call_output",
                    "call_id": key,
                    "output": json.dumps(self.results[key]),
                }
                await ws.send(
                    json.dumps(
                        {
                            "type": "response.item.create"
                            if self.live
                            else "conversation.item.create",
                            "item": item,
                        }
                    )
                )
            await ws.send(json.dumps({"type": "response.create"}))
        elif kind == "error":
            log.warning("Voice event error %s", e.get("error", {}).get("code"))

    async def run(self, ws, stop):
        stopped = None
        try:
            async with asyncio.timeout(1800):
                while True:
                    if stop.is_set():
                        stopped = stopped or time.monotonic()
                        waited = time.monotonic() - stopped
                        if waited >= drain_max or (
                            waited >= drain_min and not self.hearing
                        ):
                            break
                    try:
                        msg = json.loads(await asyncio.wait_for(ws.recv(), 0.25))
                    except TimeoutError:
                        continue
                    if msg["type"] == "session.closed":
                        break
                    await self.event(msg, ws)
        except (websockets.ConnectionClosed, TimeoutError):
            pass
        finally:
            try:
                await self.flush()
            finally:
                self.drained.set()
                await ws.close()
