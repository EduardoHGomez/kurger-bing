"""Runs before each call: loads the application and builds the prompt with it."""

import json
from datetime import date
from pathlib import Path

from .client import api

prompts = Path(__file__).with_name("prompts")
countries = {"+52": "México", "+34": "España"}


async def before_agent(aid):
    """The full instructions for this call, with what we already know filled in."""
    app = await api("GET", f"/applications/{aid}")
    phone = app["phone_number"] or ""
    country = countries.get(phone[:3])
    details = app["details"]
    saved = {k: v for k, v in details.items() if v is not None}
    data = {
        "today": date.today().isoformat(),
        "phone_prefix": phone[:3] if country else None,
        "phone_country": country,
        "stage": app["stage"],
        "status": app["status"],
        "previous_calls": app["calls"],
        "saved": saved,
        "missing": [k for k in details if k not in saved],
    }
    # A number new to us gets the proactive opening.
    recognized = bool(saved or app["calls"] or app["applied_before"])
    opening = "known_caller.md" if recognized else "new_caller.md"
    # A known number turns the open question into a yes or no.
    ask_country = "¿En qué país te gustaría repartir, en México o en España?"
    if country:
        ask_country = (
            f"Veo que tu número es de {country}, ¿te gustaría repartir en {country}?"
        )
    # An answer cannot close its section: "<" never reaches the prompt as is.
    text = json.dumps(data, ensure_ascii=False, indent=2).replace("<", "\\u003c")
    return (
        (prompts / "call.md")
        .read_text()
        .replace("{{opening}}", (prompts / opening).read_text().strip())
        .replace("{{country_question}}", ask_country)
        .replace("{{user_data}}", text)
    )
