"""After the call: the Decisions API checks each answer, then a model writes the summary."""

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


async def decide(details, evidence):
    """Ask one yes/no question per answer. Keeps the log the recruiter can read."""
    rules = (prompts / "judge.md").read_text()
    model = os.getenv("JUDGE_MODEL") or "gpt-6-luna"
    asks = questions(details)
    started = time.monotonic()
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
    odds = {a.name: a.probability for a in decision.answers}
    return {
        "model": model,
        "threshold": threshold,
        "at": datetime.now(timezone.utc).isoformat(),
        "ms": round((time.monotonic() - started) * 1000),
        "answers": [
            {"name": k, "value": details.get(k), "question": q, "score": odds[k]}
            for k, q in asks.items()
        ],
    }


async def summarize(evidence):
    model = ChatOpenAI(
        model=os.getenv("SUMMARY_MODEL") or "gpt-6.2-sol",
        reasoning_effort="low",
        timeout=30,
        max_retries=1,
    )
    try:
        reply = await model.ainvoke(
            [("system", (prompts / "summary.md").read_text()), ("human", evidence)]
        )
        return reply.text
    except Exception as exc:
        log.warning("Summary unavailable: %s", type(exc).__name__)
        return "No summary is available."


@traceable(name="evaluate")
async def evaluate(details, transcript):
    evidence = json.dumps(
        {"today": date.today(), "details": details, "transcript": transcript},
        ensure_ascii=False,
        default=str,
    )
    check, summary = await asyncio.gather(
        decide(details, evidence), summarize(evidence)
    )
    odds = {a["name"]: a["score"] for a in check["answers"]}
    return {
        "summary": summary,
        "confirmed": odds.pop("confirmed") >= threshold,
        "disagreements": [k for k, p in odds.items() if p < threshold],
        "verified": True,
        "check": check,
    }
