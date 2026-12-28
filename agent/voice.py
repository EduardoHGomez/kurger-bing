"""OpenAI session negotiation and server-side event handling for both modes."""

import asyncio
import json
import logging
import os
import time
from urllib.parse import urlparse

import httpx
import websockets

from . import live, recording
from .client import api
from .tools.collect_information import fields, save
from .tools.update_information import update
from .tools.verify_licence import verify
from .tools.withdraw_application import withdraw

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


reason = {
    "reason": {
        "type": "string",
        "description": "One short sentence in Spanish: what the person said that supports this.",
    }
}
tools = [
    function(
        "collect_information",
        "Save new answers right away. Speak your next question first, then call this in the same response. For postal_code speak only its digits, call this and wait for the result before asking anything. Only call it with at least one answer. Omit unanswered fields. Dates YYYY-MM-DD.",
        {**fields, **reason},
        ["reason"],
    ),
    function(
        "update_information",
        "Apply only an explicit correction. Call it before speaking.",
        {**fields, **reason},
        ["reason"],
    ),
    function(
        "verify_licence",
        "Check and save the verbatim reply to ¿Tienes licencia de conducir vigente? Do not paraphrase. After a clear yes or no, say your next question first, then call this in the same response.",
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
# Only Realtime reports when her last words have been played.
hang_up = function(
    "hang_up",
    "End the call. Say a short goodbye first and call this in the same response. Only when the conversation is over: the person confirmed the recap and has nothing to add, cannot talk now, withdrew, or asked to end the call. Never while a question of yours is waiting for an answer.",
    {**reason},
    ["reason"],
)


# More years of experience than this may be a mishearing, so she asks again.
max_years = 40
unsaved = "Could not validate or save. Clarify the answer."


def explain(response):
    """The backend's own reason, so she knows what to ask again."""
    try:
        detail = response.json()["detail"]
    except (ValueError, KeyError, TypeError):
        return unsaved
    return detail if isinstance(detail, str) else unsaved


def spoken(response):
    return " ".join(
        part.get("transcript") or ""
        for item in response.get("output", [])
        if item["type"] == "message"
        for part in item.get("content") or []
    )


def config(model, instructions):
    cfg = {
        "model": model,
        "instructions": instructions,
        "audio": {"output": {"voice": os.getenv("VOICE_NAME", "shimmer")}},
    }
    if model == live_model:
        cfg["instructions"] += (
            "\nDelegate every new answer and every correction to the support model in the background. Go on to the next question without narrating it."
        )
        cfg["input"] = [
            {
                "role": "developer",
                "content": [
                    {
                        "type": "input_text",
                        "text": "Greet the person in Spanish right away and wait for the answer.",
                    }
                ],
            }
        ]
        cfg["delegation"] = {
            "type": "responses",
            "responses": {
                "model": os.environ["DELEGATED_MODEL"],
                "instructions": "Support Ana Sof silently. Use the tools and return short results.\n"
                + instructions,
                "tools": tools,
                "parallel_tool_calls": False,
                "reasoning": {"effort": "medium"},
            },
        }
    else:
        cfg.update(
            type="realtime",
            tools=[
                {k: v for k, v in t.items() if k != "strict"} for t in [*tools, hang_up]
            ],
            reasoning={"effort": os.getenv("VOICE_REASONING") or "low"},
        )
        cfg["audio"]["output"]["speed"] = float(os.getenv("VOICE_SPEED") or 1.1)
        language = os.getenv("VOICE_LANGUAGE", "es")
        cfg["audio"]["input"] = {
            "transcription": {
                "model": "gpt-realtime-whisper",
                # Short answers such as "Sí" were written down in other languages.
                **({"language": language} if language else {}),
            },
            "noise_reduction": {"type": "far_field"},
            "turn_detection": {
                "type": "server_vad",
                "threshold": 0.5,
                "prefix_padding_ms": 300,
                "silence_duration_ms": int(os.getenv("VOICE_SILENCE_MS") or 400),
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
    def __init__(self, aid, cid, live, phone=False):
        self.aid, self.cid, self.live, self.phone = aid, cid, live, phone
        self.start = time.monotonic()
        self.starts = {}
        self.pending = {}
        self.results = {}
        self.fragment = None
        self.speaking = ""  # The words of the current turn, before it is saved.
        self.hearing = set()
        self.formats = {}
        self.said = {}  # When each turn began, until its audio arrives.
        self.clips = []
        self.drained = asyncio.Event()
        self.playing = None  # Whether she can still be heard. None until OpenAI says.
        self.leaving = None  # Latest moment to hang up, once she said goodbye.
        self.doubted = None  # Years of experience she still has to confirm.

    def offset(self):
        return int((time.monotonic() - self.start) * 1000)

    async def record(self, speaker, text, ms, **tool):
        if text.strip():
            await api(
                "PATCH",
                f"/conversations/{self.cid}",
                json={"speaker": speaker, "text": text, "ms": ms, **tool},
            )
            live.publish("saved", conversation_id=self.cid, application_id=self.aid)

    def say(self):
        live.publish("speaking", conversation_id=self.cid, text=self.speaking)

    async def flush(self):
        if self.fragment:
            await self.record(*self.fragment)
            self.fragment = None

    async def execute(self, name, args, ms=None):
        ms = self.offset() if ms is None else ms
        if name == "verify_licence":
            value = verify(args["answer"])
            if value == "unclear":
                return {"result": value, "warning": "Ask for a yes or no."}
            saved = await update(
                self.aid, self.cid, ms, {"has_license": value == "yes"}
            )
            return {"result": value, **saved}
        if name == "withdraw_application":
            return await withdraw(self.aid, args.get("confirmed"))
        if name not in ("collect_information", "update_information"):
            return {"error": "Unknown tool"}
        if "has_license" in args:
            return {"error": "Use verify_licence for the licence answer"}
        op = save if name == "collect_information" else update
        # The reason stays in the transcript, next to the call that gave it.
        values = {k: v for k, v in args.items() if k != "reason"}
        years = values.get("delivery_experience")
        if isinstance(years, dict) and years != self.doubted:
            if any(isinstance(n, (int, float)) and n > max_years for n in years.values()):
                # Refused once. The same answer is saved after the person confirms it.
                self.doubted = years
                return {
                    "success": False,
                    "error": f"Nothing saved. Over {max_years} years. Ask if it is right. If they confirm, call this again with the same answers.",
                }
        return await op(self.aid, self.cid, ms, values)

    def goodbye(self, words):
        """Hang up once her last words have been heard."""
        if not words.strip() or "?" in words:
            return {"error": "Say goodbye without a question, then call hang_up."}
        # Normally the end of the audio decides. This is the limit without that event.
        self.leaving = time.monotonic() + 3 + len(words.split()) / 2
        return {"success": True}

    def left(self):
        return self.leaving is not None and (
            self.playing is False or time.monotonic() >= self.leaving
        )

    async def event(self, msg, ws):
        e = msg["event"] if msg["type"] == "response.event" else msg
        kind = e["type"]
        if kind == "input_audio_buffer.speech_started":
            # One clock for both sides. The audio clock can lag behind it, and then an
            # answer would seem to come before its question.
            self.starts[e["item_id"]] = self.offset()
            self.hearing.add(e["item_id"])
            self.leaving = None  # They said something else, so stay.
        elif kind == "output_audio_buffer.started":
            self.playing = True
        elif kind in ("output_audio_buffer.stopped", "output_audio_buffer.cleared"):
            self.playing = False
        elif kind == "response.output_audio_transcript.delta":
            self.starts.setdefault(e["item_id"], self.offset())
            self.speaking += e.get("delta", "")
            self.say()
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
            ms = self.starts.pop(e.get("item_id"), self.offset())
            self.said[e.get("item_id")] = ms
            await self.record(
                "candidate" if kind.startswith("conversation") else "assistant",
                e.get("transcript", ""),
                ms,
            )
            if kind.startswith("response"):
                self.speaking = ""
                self.say()
            else:
                await self.fetch(ws, e.get("item_id"))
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
        elif kind == "conversation.item.retrieved":
            ms = self.said.pop(e["item"]["id"], None)
            for part in e["item"].get("content") or []:
                if ms is not None and part.get("audio"):
                    side = "input" if e["item"]["role"] == "user" else "output"
                    self.clips.append((ms, part["audio"], self.formats.get(side)))
        elif kind in ("session.created", "session.updated"):
            for side, value in (e["session"].get("audio") or {}).items():
                self.formats[side] = (value.get("format") or {}).get("type")
        elif kind in ("response.completed", "response.done"):
            response = e["response"]
            for item in response.get("output", []):
                if item["type"] == "message":
                    await self.fetch(ws, item.get("id"))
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
                        if call["name"] == "hang_up":
                            result = self.goodbye(spoken(response))
                        else:
                            result = await self.execute(call["name"], args, ms)
                    except httpx.HTTPStatusError as exc:
                        result = {"success": False, "error": explain(exc.response)}
                    except (
                        ValueError,
                        KeyError,
                        TypeError,
                        AttributeError,
                        httpx.HTTPError,
                    ):
                        result = {
                            "success": False,
                            "error": unsaved,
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
            # She usually asks the next question and saves in one go. Then she has
            # nothing to add, and a second reply would only talk over the caller.
            results = [self.results[c["call_id"]] for c in calls]
            asked = not self.live and "?" in spoken(response)
            if any("error" in r or "warning" in r for r in results):
                self.leaving = None
                await ws.send(json.dumps({"type": "response.create"}))
            elif not asked and self.leaving is None:
                await ws.send(json.dumps({"type": "response.create"}))
        elif kind == "error":
            log.warning("Voice event error %s", e.get("error", {}).get("code"))

    async def fetch(self, ws, item_id):
        """Ask for the audio of a phone turn. The browser records its own calls."""
        if self.phone and item_id in self.said:
            await ws.send(
                json.dumps({"type": "conversation.item.retrieve", "item_id": item_id})
            )

    async def save_recording(self):
        if not self.clips:
            return
        log.info("Recording %s turns, formats %s", len(self.clips), self.formats)
        audio = await asyncio.to_thread(recording.build, self.clips)
        await api(
            "POST",
            f"/conversations/{self.cid}/audio",
            files={"file": ("call.wav", audio, "audio/wav")},
        )

    async def run(self, ws, stop):
        stopped = None
        try:
            async with asyncio.timeout(1800):
                while True:
                    if self.left():
                        stop.set()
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
