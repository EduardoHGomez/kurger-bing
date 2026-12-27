from ..client import api


async def withdraw(aid, confirmed):
    if confirmed is not True:
        return {"success": False, "error": "Confirm withdrawal first"}
    await api("POST", f"/applications/{aid}/withdraw")
    return {"success": True}
