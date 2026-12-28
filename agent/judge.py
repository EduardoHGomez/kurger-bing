"""After the call: the Decisions API checks each saved answer, and a model writes the summary."""

import asyncio
import json
import logging
import os
import time
from datetime import date, datetime, timezone
from pathlib import Path

from langchain_openai import ChatOpenAI
from langsmith import traceable
from openai import AsyncOpenAI

log = logging.getLogger("uvicorn.error")
prompts = Path(__file__).with_name("prompts")
threshold = 0.5
model = "gpt-6-luna"  # The only model the Decisions API accepts.


def questions(details):
    asks = {
        k: f"Is the saved answer {k} = {json.dumps(v, ensure_ascii=False, default=str)} "
        "what the candidate last said about it?"
        for k, v in details.items()
        if v is not None
    }
    asks["confirmed"] = (
        "Did the assistant recap the answers, and did the candidate clearly confirm "
        "that recap after the last change?"
    )
    return asks


async def score(asks, evidence):
    """The probability, from 0 to 1, that the answer to each question is yes."""
    rules = (prompts / "judge.md").read_text()
    async with AsyncOpenAI(timeout=30, max_retries=1) as client:
        decision = await client.decisions.create(
            model=model,
            input=evidence,
            questions=[
                {"type": "predicate", "name": k, "instructions": f"{rules}\n{q}"}
                for k, q in asks.items()
            ],
        )
    # A refusal has no probability. It raises here, so a person reviews the call.
    return {a.name: a.probability for a in decision.answers}


async def summarize(evidence):
    writer = ChatOpenAI(
        model=os.getenv("SUMMARY_MODEL") or "gpt-6.2-sol",
        reasoning_effort="low",
        timeout=45,
        max_retries=1,
    )
    rules = (prompts / "summary.md").read_text()
    try:
        return (await writer.ainvoke([("system", rules), ("human", evidence)])).text
    except Exception as exc:
        # The scores decide the result, so a missing summary does not change it.
        log.warning("Summary unavailable: %s", type(exc).__name__)
        return "No summary is available."


@traceable(name="evaluate")
async def evaluate(details, transcript):
    evidence = json.dumps(
        {"today": date.today(), "details": details, "transcript": transcript},
        ensure_ascii=False,
        default=str,
    )
    asks = questions(details)
    started = time.monotonic()
    odds, summary = await asyncio.gather(score(asks, evidence), summarize(evidence))
    check = {
        "model": model,
        "threshold": threshold,
        "at": datetime.now(timezone.utc).isoformat(),
        "ms": round((time.monotonic() - started) * 1000),
        "answers": [
            {"name": k, "value": details.get(k), "question": q, "score": odds[k]}
            for k, q in asks.items()
        ],
    }
    return {
        "summary": summary,
        "confirmed": odds.pop("confirmed") >= threshold,
        "disagreements": [k for k, p in odds.items() if p < threshold],
        "verified": True,
        "check": check,
    }
