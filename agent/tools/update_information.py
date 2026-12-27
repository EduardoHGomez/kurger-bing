from .collect_information import save


async def update(aid, cid, ms, values):
    return await save(aid, cid, ms, values, correction=True)
