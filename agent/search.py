"""Search by meaning: embeds each application's fields and summary.

Run `python -m agent.search` to index the applications already saved.
"""

import asyncio

from dotenv import load_dotenv
from openai import AsyncOpenAI

from .client import api

model = "text-embedding-3-small"


def describe(details, summary):
    """The text that stands for one application."""
    lines = ["Delivery driver applicant"]
    for name, value in details.items():
        if value is None:
            continue
        if name == "delivery_experience":
            value = ", ".join(f"{k} {v:g} years" for k, v in value.items()) or "none"
        elif isinstance(value, bool):
            value = "yes" if value else "no"
        lines.append(f"{name.replace('_', ' ')}: {value}")
    return "\n".join([*lines, f"summary: {summary}" if summary else ""]).strip()


async def embed(text):
    async with AsyncOpenAI(timeout=15, max_retries=1) as client:
        reply = await client.embeddings.create(model=model, input=text)
    return reply.data[0].embedding


async def index(aid):
    details = (await api("GET", f"/applications/{aid}"))["details"]
    calls = await api("GET", f"/applications/{aid}/conversations")
    summary = max(calls, key=lambda c: c["created_at"])["summary"] if calls else None
    content = describe(details, summary)
    await api(
        "PUT",
        f"/applications/{aid}/embedding",
        json={"content": content, "model": model, "embedding": await embed(content)},
    )


async def search(query):
    """Application ids, closest first."""
    body = {"query": query, "embedding": await embed(query)}
    return await api("POST", "/search", json=body)


async def index_all():
    apps = [a for a in await api("GET", "/applications") if a["calls"]]
    for a in apps:
        await index(a["id"])
    print(f"Indexed {len(apps)} applications")


if __name__ == "__main__":
    load_dotenv()
    asyncio.run(index_all())
