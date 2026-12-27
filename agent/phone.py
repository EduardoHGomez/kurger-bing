"""Phone calls: OpenAI receives them over SIP and announces each one by webhook."""

import json
import os
import re

import httpx
import websockets
from openai import OpenAI

from .voice import config

model = "gpt-realtime-2.1"  # Phone calls use Realtime, not Live.
notice = "\nEsta llamada se graba. En tu primer turno, justo después de presentarte, di “Esta llamada se graba.” y continúa con tu apertura."
max_calls = 3  # Anyone can dial the number, so cap the simultaneous cost.


def verified(body, headers):
    """Return the event, or raise if OpenAI did not sign it."""
    client = OpenAI(
        api_key=os.environ["OPENAI_API_KEY"],
        webhook_secret=os.environ["OPENAI_WEBHOOK_SECRET"],
    )
    client.webhooks.verify_signature(body, headers)
    return json.loads(body)


def caller(sip_headers):
    """The caller's number in E.164, or None when it is hidden."""
    value = next((h["value"] for h in sip_headers if h["name"].lower() == "from"), "")
    found = re.search(r"(?:sips?|tel):\+?([1-9]\d{6,14})(?=[@;>]|$)", value)
    if not found:
        return None
    # Some networks still send the old mobile 1 after Mexico's country code.
    return "+" + re.sub(r"^521(?=\d{10}$)", "52", found[1])


async def control(call_id, action, **body):
    async with httpx.AsyncClient(
        base_url="https://api.openai.com/v1/realtime/calls/",
        headers={"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]},
        timeout=15,
    ) as c:
        r = await c.post(f"{call_id}/{action}", json=body)
        r.raise_for_status()


async def answer(call_id, ctx):
    """Pick up and speak first."""
    await control(call_id, "accept", **config(model, ctx))
    ws = await websockets.connect(
        "wss://api.openai.com/v1/realtime?call_id=" + call_id,
        additional_headers={"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]},
        open_timeout=10,
        max_size=None,  # The audio of a long turn is over the 1 MB default.
    )
    await ws.send(json.dumps({"type": "response.create"}))
    return ws
