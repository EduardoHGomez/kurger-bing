"""After the call: one model checks each saved answer and writes the summary."""

import json
import os
import time
from datetime import date, datetime, timezone
from pathlib import Path

from langchain_openai import ChatOpenAI
from langsmith import traceable
from pydantic import Field, create_model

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


async def review(asks, evidence):
    """Score every question from 0 to 1 and summarize the call, in one request."""
    # One required field per question, so the model cannot skip an answer.
    scores = create_model(
        "Scores",
        **{k: (float, Field(ge=0, le=1, description=q)) for k, q in asks.items()},
    )
    shape = create_model("Review", scores=(scores, ...), summary=(str, ...))
    model = ChatOpenAI(
        model=os.getenv("SUMMARY_MODEL") or "gpt-6.2-sol",
        reasoning_effort="low",
        timeout=45,
        max_retries=1,
    ).with_structured_output(shape, method="json_schema", strict=True)
    rules = "\n\n".join(
        (prompts / name).read_text() for name in ("judge.md", "summary.md")
    )
    # A refusal or a missing score raises, so a person reviews the call.
    reply = await model.ainvoke([("system", rules), ("human", evidence)])
    return reply.scores.model_dump(), reply.summary


@traceable(name="evaluate")
async def evaluate(details, transcript):
    evidence = json.dumps(
        {"today": date.today(), "details": details, "transcript": transcript},
        ensure_ascii=False,
        default=str,
    )
    asks = questions(details)
    started = time.monotonic()
    odds, summary = await review(asks, evidence)
    check = {
        "model": os.getenv("SUMMARY_MODEL") or "gpt-6.2-sol",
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
