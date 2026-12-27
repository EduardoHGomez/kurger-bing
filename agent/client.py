import os

import httpx


async def api(method, path, **kwargs):
    async with httpx.AsyncClient(
        base_url=os.environ["BACKEND_URL"],
        timeout=10,
        headers={"x-service-key": os.environ["INTERNAL_API_KEY"]},
    ) as c:
        r = await c.request(method, path, **kwargs)
        r.raise_for_status()
        return r.json()
