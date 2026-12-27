"""Live updates for open browser tabs, over one WebSocket each.

Messages carry the words being spoken and say what changed. The saved data itself
is still read from the backend, so there is one source of truth.
"""

import asyncio
from contextlib import suppress

from starlette.websockets import WebSocket, WebSocketDisconnect

queues = set()


def publish(type, **data):
    for queue in list(queues):
        try:
            queue.put_nowait({"type": type, **data})
        except asyncio.QueueFull:
            # A stuck tab. Dropping it makes the browser reconnect and start fresh.
            queues.discard(queue)
            queue.shutdown(immediate=True)


async def serve(ws: WebSocket, first):
    await ws.accept()
    queue = asyncio.Queue(maxsize=500)
    queues.add(queue)

    async def send():
        with suppress(asyncio.QueueShutDown, WebSocketDisconnect, RuntimeError):
            await ws.send_json(first())
            while True:
                await ws.send_json(await queue.get())

    async def closed():
        with suppress(WebSocketDisconnect, RuntimeError):
            while True:
                await ws.receive_text()

    tasks = [asyncio.create_task(send()), asyncio.create_task(closed())]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        queues.discard(queue)
        for task in tasks:
            task.cancel()
        with suppress(WebSocketDisconnect, RuntimeError):
            await ws.close()
