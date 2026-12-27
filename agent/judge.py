import json
import os
from pathlib import Path

from langchain_openai import ChatOpenAI
from pydantic import BaseModel


class Assessment(BaseModel):
    summary: str
    confirmed: bool
    disagreements: list[str]


async def evaluate(details, transcript):
    model = ChatOpenAI(
        model=os.environ["JUDGE_MODEL"], timeout=30, max_retries=0
    ).with_structured_output(Assessment)
    prompt = Path(__file__).with_name("prompts").joinpath("judge.md").read_text()
    result = await model.ainvoke(
        [
            ("system", prompt),
            (
                "human",
                json.dumps(
                    {"details": details, "transcript": transcript}, ensure_ascii=False
                ),
            ),
        ]
    )
    return {**result.model_dump(), "verified": True}
