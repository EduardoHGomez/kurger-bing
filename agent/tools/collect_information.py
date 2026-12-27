from ..client import api

fields = {
    k: {"type": "string"}
    for k in ("first_name", "last_name", "city", "country", "start_date")
}
fields.update(
    postal_code={
        "type": "string",
        "description": "Five digits, keeping any leading zero. Save it on its own.",
    },
    availability={"type": "string", "enum": ["weekends", "part-time", "full-time"]},
    preferred_schedule={
        "type": "string",
        "enum": ["morning", "afternoon", "evening", "flexible"],
    },
    delivery_experience={"type": "object", "additionalProperties": {"type": "number"}},
)


async def save(aid, cid, ms, values, correction=False):
    return await api(
        "PATCH",
        f"/applications/{aid}/details",
        params={"conversation_id": cid, "offset_ms": ms, "correction": correction},
        json=values,
    )
