from ..client import api


async def withdraw(aid, confirmed):
    if confirmed is not True:
        return {"success": False, "error": "Confirm withdrawal first"}
    app = await api("POST", f"/applications/{aid}/withdraw")
    return {"success": True, "stage": app["stage"], "status": app["status"]}
