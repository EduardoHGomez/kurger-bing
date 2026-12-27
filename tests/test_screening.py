import asyncio
import base64
import hashlib
import hmac
import json
import os
import time
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

# Tests run only on local Postgres and always roll back.
os.environ.update(
    INTERNAL_API_KEY="test-internal",
    ADMIN_USERNAME="test-admin",
    SESSION_SECRET="test-session",
    SERVICE_AREAS="Guadalajara",
    LANGSMITH_TRACING="false",
    DELEGATED_MODEL="gpt-6-luna",
    VOICE_NAME="shimmer",
    ADMIN_PASSWORD_HASH="test:"
    + hashlib.scrypt(b"test-only", salt=b"test", n=2**14, r=8, p=1).hex(),
)
from agent import middleware, phone, voice
from agent.tools.verify_licence import verify
from backend.main import app, db, in_service_area


@pytest.fixture
def client():
    conn = psycopg.connect(
        "postgresql://postgres:postgres@localhost:54322/postgres",
        options="-c search_path=screening",
        row_factory=dict_row,
    )
    app.dependency_overrides[db] = lambda: conn
    try:
        with TestClient(app) as c:
            yield c
    finally:
        app.dependency_overrides.clear()
        conn.rollback()
        conn.close()


internal = {"x-service-key": "test-internal"}


def start(c):
    aid = c.post("/applications", headers=internal, json={}).json()["id"]
    path = f"/applications/{aid}"
    cid = c.post(
        path + "/conversations?model=gpt-realtime-2.1", headers=internal
    ).json()["id"]
    return path, cid


def test_auth(client):
    assert client.get("/applications").status_code == 401
    assert client.post(
        "/auth/login", json={"username": "test-admin", "password": "test-only"}
    ).is_success
    assert client.get("/applications").is_success
    assert (
        client.post(
            "/conversations/" + str(uuid4()) + "/complete", json={"summary": "x"}
        ).status_code
        == 403
    )
    client.post("/auth/logout")
    assert client.get("/applications").status_code == 401


def test_candidate_with_two_applications(client):
    client.headers.update(internal)
    first = client.post("/applications", json={}).json()
    second = client.post(
        "/applications", json={"candidate_id": first["candidate_id"]}
    ).json()
    assert second["id"] != first["id"]
    assert second["candidate_id"] == first["candidate_id"]
    assert client.get("/applications/" + second["id"]).json()["calls"] == 0
    missing = client.post("/applications", json={"candidate_id": str(uuid4())})
    assert missing.status_code == 404


def test_tool_turn_is_stored(client):
    path, cid = start(client)
    turn = dict(
        speaker="tool",
        text="collect_information",
        ms=19000,
        args={"country": "España"},
        result={"success": True},
    )
    url = "/conversations/" + cid
    assert client.patch(url, headers=internal, json=turn).is_success
    assert client.get(url, headers=internal).json()["transcript"] == [turn]
    assert client.get(path, headers=internal).json()["calls"] == 1


def test_corrections(client):
    path, cid = start(client)
    client.headers.update(internal)
    assert client.get(path).json()["details"]["city"] is None
    url = path + "/details?conversation_id=" + cid + "&offset_ms=2300"
    assert client.patch(url, json={"city": "Madrid"}).is_success
    assert client.patch(url, json={"city": "Barcelona"}).status_code == 409
    assert client.patch(url + "&correction=true", json={"city": "Barcelona"}).is_success
    for data in (
        {"decision": "qualified"},
        {"availability": "weekdays"},
        {"has_license": "no"},
        {"city": None},
        {"delivery_experience": {"test": -1}},
    ):
        assert client.patch(url, json=data).status_code == 422
    log = client.get(path + "/logs").json()[0]
    assert (log["previous_value"], log["new_value"], log["offset_ms"]) == (
        "Madrid",
        "Barcelona",
        2300,
    )
    assert client.post(path + "/withdraw").is_success
    assert client.patch(url, json={"country": "Spain"}).status_code == 409


@pytest.mark.parametrize(
    "licence,confirmed,expected",
    [
        (True, True, "qualified"),
        (False, True, "unqualified"),
        (True, False, "conflict"),
        (None, True, "incomplete"),
    ],
)
def test_decisions(client, licence, confirmed, expected):
    path, cid = start(client)
    client.headers.update(internal)
    data = dict(
        first_name="Ana",
        last_name="Cruz",
        city="Guadalajara",
        country="México",
        availability="full-time",
        preferred_schedule="morning",
        delivery_experience={},
        start_date="2027-01-10",
    )
    if licence is not None:
        data.update(has_license=licence)
    assert client.patch(path + "/details", json=data).is_success
    url = "/conversations/" + cid + "/complete"
    assert (
        client.post(
            url, json=dict(summary="Test", confirmed=confirmed, verified=True)
        ).json()["decision"]
        == expected
    )
    assert client.post(url, json={"summary": "again"}).json() == {"closed": True}


def test_unknown_city_goes_to_review(client):
    path, cid = start(client)
    client.headers.update(internal)
    data = dict(
        first_name="Ana",
        last_name="Cruz",
        city="Zapopan",
        country="México",
        has_license=True,
        availability="full-time",
        preferred_schedule="morning",
        delivery_experience={},
        start_date="2027-01-10",
    )
    assert client.patch(path + "/details", json=data).is_success
    result = client.post(
        "/conversations/" + cid + "/complete",
        json=dict(summary="Test", confirmed=True, verified=True),
    ).json()
    assert result == {"status": "human_review", "decision": "conflict"}


def test_city_names(monkeypatch):
    monkeypatch.setenv("SERVICE_AREAS", "Ciudad de México, Guadalajara")
    for city in ("CDMX", "ciudad de mexico", "México, D.F.", "D.F.", " GUADALAJARA "):
        assert in_service_area(city), city
    for city in ("México", "Madrid", "Guadalupe"):
        assert not in_service_area(city), city


@pytest.mark.parametrize(
    "expected,answers",
    [
        (
            "yes",
            [
                "Sí",
                "Sí, la tengo.",
                "Claro que sí",
                "Sí, está al día",
                "La tengo vigente",
            ],
        ),
        (
            "no",
            ["No", "No, todavía no.", "Claro que no", "Ya se me venció", "No la tengo"],
        ),
        (
            "unclear",
            [
                "Sí, pero se venció",
                "Creo que sí",
                "No está vencida",
                "No, sí tengo",
                "Sí, está en trámite",
                "¿Vigente?",
                "Tengo licencia",
                "",
            ],
        ),
    ],
)
def test_licence_answers(expected, answers):
    for answer in answers:
        assert verify(answer) == expected, answer


@pytest.mark.parametrize("transcribed", [True, False])
def test_hang_up_waits_for_last_answer(transcribed, monkeypatch):
    async def run():
        api = AsyncMock()
        monkeypatch.setattr(voice, "api", api)
        monkeypatch.setattr(voice, "drain_min", 0.1)
        monkeypatch.setattr(voice, "drain_max", 0.8)
        events = asyncio.Queue()
        ws = AsyncMock()
        ws.recv = events.get
        session = voice.Interview("a", "c", False)
        stop = asyncio.Event()
        await events.put(
            json.dumps(dict(type="input_audio_buffer.speech_started", item_id="last"))
        )
        task = asyncio.create_task(session.run(ws, stop))
        await asyncio.sleep(0.05)
        stop.set()
        await asyncio.sleep(0.3)
        assert not session.drained.is_set()
        if transcribed:
            await events.put(
                json.dumps(
                    dict(
                        type="conversation.item.input_audio_transcription.completed",
                        item_id="last",
                        transcript="Sí, correcto.",
                    )
                )
            )
        await asyncio.wait_for(task, 2)
        assert session.drained.is_set()
        ws.close.assert_awaited()
        texts = [c.kwargs["json"]["text"] for c in api.await_args_list]
        assert texts == (["Sí, correcto."] if transcribed else [])

    asyncio.run(run())


@pytest.mark.parametrize("live", [False, True])
def test_events(live, monkeypatch):
    async def run():
        config = voice.config(
            voice.live_model if live else "gpt-realtime-2.1", "example"
        )
        assert config["audio"]["output"]["voice"] == "shimmer"
        if not live:
            assert all("strict" not in t for t in config["tools"])
        ws = AsyncMock()
        api = AsyncMock()
        monkeypatch.setattr(voice, "api", api)
        session = voice.Interview("a", "c", live)

        async def emit(e):
            await session.event(
                {"type": "response.event", "event": e, "delegation_id": "d"}
                if live
                else e,
                ws,
            )

        item = dict(
            type="function_call",
            call_id="1",
            name="verify_licence",
            arguments=json.dumps({"answer": "Sí"}),
        )
        await emit(dict(type="response.output_item.done", response_id="r", item=item))
        await emit(
            dict(
                type="response.completed" if live else "response.done",
                response={"id": "r", "output": []},
            )
        )
        msg = json.loads(ws.send.await_args_list[0].args[0])
        assert msg["type"] == (
            "response.item.create" if live else "conversation.item.create"
        )
        assert json.loads(msg["item"]["output"]) == {"result": "yes"}
        turn = api.await_args.kwargs["json"]
        assert (turn["text"], turn["args"], turn["result"]) == (
            "verify_licence",
            {"answer": "Sí"},
            {"result": "yes"},
        )
        assert "error" in await session.execute(
            "collect_information", {"has_license": False}
        )
        assert verify("Sí, pero se venció") == "unclear"

    asyncio.run(run())


def test_realtime_webrtc_negotiation(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    connect = AsyncMock()
    monkeypatch.setattr(voice.websockets, "connect", connect)

    async def accept(client, url, *, files):
        assert (
            str(client.base_url.join(url)) == "https://api.openai.com/v1/realtime/calls"
        )
        assert files["sdp"][1] == "test-offer"
        cfg = json.loads(files["session"][1])
        assert cfg["type"] == "realtime"
        assert cfg["model"] == "gpt-realtime-2.1"
        assert cfg["audio"]["output"]["voice"] == "shimmer"
        assert "nombre completo" in cfg["instructions"]
        return httpx.Response(
            201,
            text="test-answer",
            headers={"Location": "/v1/realtime/calls/rtc_test"},
            request=client.build_request("POST", url),
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", accept)
    answer, _ = asyncio.run(
        voice.negotiate("gpt-realtime-2.1", "test-offer", "context")
    )
    assert answer == "test-answer"
    assert (
        connect.await_args.args[0]
        == "wss://api.openai.com/v1/realtime?call_id=rtc_test"
    )


def test_new_number_gets_proactive_opening(client, monkeypatch):
    client.headers.update(internal)

    async def api(method, path):
        return client.request(method, path).json()

    monkeypatch.setattr(middleware, "api", api)

    def opening(aid):
        return "Be proactive" in asyncio.run(middleware.before_agent(aid))

    phone = {"phone_number": "+523300000001"}
    first = client.post("/applications", json=phone).json()["id"]
    assert opening(first)
    # A second application from the same number is no longer a new caller.
    second = client.post("/applications", json=phone).json()["id"]
    assert not opening(second)
    # Two people without a number are never matched to each other.
    blank = client.post("/applications", json={}).json()["id"]
    assert opening(blank)
    client.patch(f"/applications/{blank}/details", json={"first_name": "Ana"})
    assert not opening(blank)
    path, _ = start(client)
    assert not opening(path.split("/")[-1])


def test_caller_number():
    def number(value):
        return phone.caller([{"name": "From", "value": value}])

    assert number('"Ana" <sip:+523312345678@sip.example.com>;tag=1') == "+523312345678"
    assert number("sip:5213312345678@sip.example.com") == "+523312345678"
    assert number("<sip:+34600111222;user=phone@x>") == "+34600111222"
    assert number("<sip:anonymous@anonymous.invalid>") is None
    assert phone.caller([]) is None


def test_calls_match_the_open_application(client):
    assert client.post("/calls", json={}).status_code == 403
    client.headers.update(internal)
    data = {"phone_number": "+523300000002"}
    first = client.post("/calls", json=data).json()
    assert client.post("/calls", json=data).json()["id"] == first["id"]
    client.post(f"/applications/{first['id']}/withdraw")
    again = client.post("/calls", json=data).json()
    assert again["id"] != first["id"]
    assert again["candidate_id"] == first["candidate_id"]
    assert client.post("/calls", json=data).json()["id"] == again["id"]
    hidden = [client.post("/calls", json={}).json()["id"] for _ in range(2)]
    assert hidden[0] != hidden[1]


def signed(body, secret, age=0):
    stamp = str(int(time.time()) - age)
    mac = hmac.new(secret, f"wh_1.{stamp}.{body}".encode(), hashlib.sha256).digest()
    return {
        "webhook-id": "wh_1",
        "webhook-timestamp": stamp,
        "webhook-signature": "v1," + base64.b64encode(mac).decode(),
    }


@pytest.mark.parametrize("fails", [False, True])
def test_phone_call(client, monkeypatch, fails):
    """A signed webhook is answered once, saved, hung up and assessed."""
    from agent import main as agent

    secret = b"test-webhook-secret"
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv(
        "OPENAI_WEBHOOK_SECRET", "whsec_" + base64.b64encode(secret).decode()
    )

    async def api(method, path, **kw):
        r = client.request(method, path, headers=internal, **kw)
        r.raise_for_status()
        return r.json()

    for module in (agent, middleware, voice):
        monkeypatch.setattr(module, "api", api)
    control, ws = AsyncMock(), AsyncMock()
    said = dict(
        type="response.output_audio_transcript.done", item_id="1", transcript="Hola"
    )
    ws.recv.side_effect = [json.dumps(said), json.dumps({"type": "session.closed"})]
    connect = AsyncMock(return_value=ws, side_effect=OSError if fails else None)
    monkeypatch.setattr(phone, "control", control)
    monkeypatch.setattr(phone.websockets, "connect", connect)
    monkeypatch.setattr(
        agent, "evaluate", AsyncMock(return_value={"summary": "s", "confirmed": False})
    )
    body = json.dumps(
        dict(
            type="realtime.call.incoming",
            data=dict(
                call_id="rtc_1",
                sip_headers=[{"name": "From", "value": "<sip:+523300000003@x>"}],
            ),
        )
    )

    async def run():
        transport = httpx.ASGITransport(app=agent.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
            for bad in (
                {},
                signed(body, b"wrong"),
                signed(body, secret, age=3600),
            ):
                r = await c.post("/calls/incoming", content=body, headers=bad)
                assert r.status_code == 400
            assert not agent.phone_calls
            headers = signed(body, secret)
            for _ in range(2):
                r = await c.post("/calls/incoming", content=body, headers=headers)
                assert r.status_code == 200
            await asyncio.wait_for(asyncio.gather(*agent.phone_calls.values()), 5)

    asyncio.run(run())
    assert not agent.phone_calls and not agent.running
    actions = [c.args[1] for c in control.await_args_list]
    assert actions == ["accept"] + (["reject", "hangup"] if fails else ["hangup"])
    accepted = control.await_args_list[0].kwargs
    assert accepted["type"] == "realtime" and "Be proactive" in accepted["instructions"]
    app_row = client.post(
        "/calls", headers=internal, json={"phone_number": "+523300000003"}
    ).json()
    calls = client.get(
        f"/applications/{app_row['id']}/conversations", headers=internal
    ).json()
    assert len(calls) == 1 and calls[0]["ended_at"]
    if not fails:
        assert json.loads(ws.send.await_args_list[0].args[0]) == {
            "type": "response.create"
        }
        assert calls[0]["transcript"][0]["text"] == "Hola"
