"""Private screening API. All durable changes pass through this service."""

import hashlib
import os
import re
import secrets
import time
import unicodedata
from collections import defaultdict, deque
from datetime import date
from pathlib import Path
from typing import Literal
from uuid import UUID

import psycopg
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from itsdangerous import BadData, URLSafeTimedSerializer
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, NonNegativeFloat

load_dotenv()
app = FastAPI(title="Sazón · Screening")
sign = URLSafeTimedSerializer(os.environ["SESSION_SECRET"])
admin = os.environ["ADMIN_USERNAME"]
audio = Path(os.getenv("RECORDINGS", "recordings"))
attempts = defaultdict(deque)


def db():
    with psycopg.connect(
        os.environ["DATABASE_URL"],
        row_factory=dict_row,
        options="-c search_path=screening",
    ) as conn:
        yield conn


def internal(req: Request):
    return secrets.compare_digest(
        req.headers.get("x-service-key", ""), os.environ["INTERNAL_API_KEY"]
    )


def user(req: Request):
    if internal(req):
        return "voice_agent"
    try:
        if sign.loads(req.cookies.get("sazon", ""), max_age=28800) == admin:
            return "recruiter"
    except BadData:
        pass
    raise HTTPException(401, "Sign in to continue")


def service(req: Request):
    if not internal(req):
        raise HTTPException(403, "Agent only")


def one(conn, query, args):
    row = conn.execute(query, args).fetchone()
    if not row:
        raise HTTPException(404, "Record not found")
    return row


def actor(conn, who, cid=None, ms=None):
    for key, val in [("actor", who), ("conversation_id", cid), ("offset_ms", ms)]:
        if val is not None:
            conn.execute(
                "select set_config(%s,%s,true)", ("screening." + key, str(val))
            )


class Login(BaseModel):
    username: str
    password: str = Field(max_length=512)


@app.get("/health")
def health(conn=Depends(db)):
    conn.execute("select id from applications limit 0")
    return {"ok": True}


@app.post("/auth/login")
def login(data: Login, req: Request, res: Response):
    recent = attempts[req.client.host]
    while recent and time.monotonic() - recent[0] > 60:
        recent.popleft()
    if len(recent) >= 10:
        raise HTTPException(429, "Try again in one minute")
    salt, digest = os.environ["ADMIN_PASSWORD_HASH"].split(":")
    check = hashlib.scrypt(
        data.password.encode(), salt=salt.encode(), n=2**14, r=8, p=1
    ).hex()
    if not secrets.compare_digest(check, digest) or data.username != admin:
        recent.append(time.monotonic())
        raise HTTPException(401, "Incorrect username or password")
    res.set_cookie(
        "sazon",
        sign.dumps(admin),
        max_age=28800,
        httponly=True,
        samesite="strict",
        secure=os.getenv("SECURE_COOKIE") == "true",
    )
    return {"username": admin}


@app.post("/auth/logout")
def logout(res: Response):
    res.delete_cookie("sazon")
    return {"ok": True}


@app.get("/auth/me")
def me(who=Depends(user)):
    return {"username": admin}


class New(BaseModel):
    phone_number: str | None = Field(default=None, pattern=r"^\+[1-9]\d{6,14}$")
    # Set to open another application for someone who already applied.
    candidate_id: UUID | None = None


@app.post("/applications", status_code=201)
def create(data: New, conn=Depends(db), who=Depends(user)):
    if data.candidate_id:
        one(conn, "select id from candidates where id=%s", (data.candidate_id,))
        return one(
            conn,
            "insert into applications(candidate_id) values(%s) returning *",
            (data.candidate_id,),
        )
    return one(
        conn,
        """with c as (insert into candidates(phone_number) values (%s) returning id)
      insert into applications(candidate_id) select id from c returning *""",
        (data.phone_number,),
    )


class Caller(BaseModel):
    phone_number: str | None = Field(default=None, pattern=r"^\+[1-9]\d{6,14}$")


@app.post("/calls", dependencies=[Depends(service)])
def call(data: Caller, conn=Depends(db)):
    """Continue the caller's latest open application, or start a new one."""
    if data.phone_number:
        conn.execute("select pg_advisory_xact_lock(hashtext(%s))", (data.phone_number,))
        found = conn.execute(
            """select a.id,a.candidate_id,a.status from applications a
          join candidates c on c.id=a.candidate_id where c.phone_number=%s
          order by a.status='withdrawn', a.created_at desc limit 1""",
            (data.phone_number,),
        ).fetchone()
        if found and found["status"] != "withdrawn":
            return found
        if found:
            return create(New(candidate_id=found["candidate_id"]), conn, None)
    return create(New(phone_number=data.phone_number), conn, None)


base = """select a.*,c.phone_number,to_jsonb(d)-'application_id'-'updated_at' as details,
(select count(*) from conversations v where v.application_id=a.id) as calls,
array(select v.created_at from conversations v where v.application_id=a.id order by v.created_at) as called_at,
exists(select 1 from applications o join candidates p on p.id=o.candidate_id
  where o.id<>a.id and (p.id=c.id or p.phone_number=c.phone_number)) as applied_before
from applications a join candidates c on c.id=a.candidate_id join application_details d on d.application_id=a.id"""


@app.get("/applications")
def listing(conn=Depends(db), who=Depends(user)):
    return conn.execute(base + " order by a.created_at desc").fetchall()


@app.get("/applications/{id}")
def get(id: UUID, conn=Depends(db), who=Depends(user)):
    return one(conn, base + " where a.id=%s", (id,))


class Details(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, str_min_length=1, str_max_length=120
    )
    first_name: str | None = None
    last_name: str | None = None
    country: str | None = None
    city: str | None = None
    has_license: bool | None = Field(default=None, strict=True)
    availability: Literal["full-time", "part-time", "weekends"] | None = None
    preferred_schedule: (
        Literal["morning", "afternoon", "evening", "flexible"] | None
    ) = None
    delivery_experience: dict[str, NonNegativeFloat] | None = None
    start_date: date | None = None


def lock_app(conn, id):
    a = one(conn, "select * from applications where id=%s for update", (id,))
    if a["status"] == "withdrawn":
        raise HTTPException(409, "Application withdrawn")
    return a


@app.patch("/applications/{id}/details")
def patch(
    id: UUID,
    data: Details,
    conversation_id: UUID | None = None,
    offset_ms: int | None = None,
    correction: bool = False,
    conn=Depends(db),
    who=Depends(user),
):
    lock_app(conn, id)
    changes = data.model_dump(exclude_unset=True)
    if not changes or None in changes.values():
        raise HTTPException(422, "Provide answered fields only")
    if conversation_id:
        one(
            conn,
            "select id from conversations where application_id=%s and id=%s and ended_at is null",
            (id, conversation_id),
        )
    actor(conn, who, conversation_id, offset_ms)
    old = get(id, conn, who)["details"]
    if (
        who == "voice_agent"
        and not correction
        and any(
            old[k] is not None and old[k] != v
            for k, v in data.model_dump(mode="json", exclude_unset=True).items()
        )
    ):
        raise HTTPException(409, "Use update_information to correct a previous answer")
    # Only declared Details fields are allowed as columns.
    assignments = ",".join(f"{k}=%s" for k in changes)
    values = [Jsonb(v) if isinstance(v, dict) else v for v in changes.values()]
    conn.execute(
        f"update application_details set {assignments} where application_id=%s",
        (*values, id),
    )
    updated = get(id, conn, who)["details"]
    if updated != old:
        conn.execute(
            "update applications set decision=null,status='in_progress' where id=%s",
            (id,),
        )
        conn.execute(
            "update conversations set confirmed_at=null where application_id=%s and ended_at is null",
            (id,),
        )
    return {
        "success": True,
        "saved": list(changes),
        "missing": [k for k, v in updated.items() if v is None],
    }


@app.get("/applications/{id}/logs")
def logs(id: UUID, conn=Depends(db), who=Depends(user)):
    return conn.execute(
        "select * from application_logs where application_id=%s order by created_at desc",
        (id,),
    ).fetchall()


@app.post("/applications/{id}/withdraw")
def withdraw(id: UUID, conn=Depends(db), who=Depends(user)):
    actor(conn, who)
    return one(
        conn,
        "update applications set status='withdrawn',decision=null where id=%s returning *",
        (id,),
    )


@app.get("/applications/{id}/conversations")
def history(id: UUID, conn=Depends(db), who=Depends(user)):
    return conn.execute(
        "select * from conversations where application_id=%s order by created_at desc",
        (id,),
    ).fetchall()


@app.post("/applications/{id}/conversations", dependencies=[Depends(service)])
def begin(id: UUID, model: str, conn=Depends(db)):
    lock_app(conn, id)
    actor(conn, "system")
    conn.execute(
        "update conversations set ended_at=now() where application_id=%s and ended_at is null and created_at<now()-interval '1 hour'",
        (id,),
    )
    if conn.execute(
        "select id from conversations where application_id=%s and ended_at is null",
        (id,),
    ).fetchone():
        raise HTTPException(409, "Interview already running")
    conn.execute(
        "update applications set status='in_progress',decision=null where id=%s", (id,)
    )
    return one(
        conn,
        "insert into conversations(application_id,model) values(%s,%s) returning id",
        (id, model),
    )


@app.get("/conversations/{cid}")
def conversation(cid: UUID, conn=Depends(db), who=Depends(user)):
    return one(conn, "select * from conversations where id=%s", (cid,))


class Turn(BaseModel):
    speaker: Literal["candidate", "assistant", "tool"]
    text: str = Field(max_length=12000)
    ms: int = Field(ge=0)
    # Tool turns only: what the model sent and what came back.
    args: dict | None = None
    result: dict | None = None


@app.patch("/conversations/{cid}", dependencies=[Depends(service)])
def append(cid: UUID, turn: Turn, conn=Depends(db)):
    return one(
        conn,
        "update conversations set transcript=transcript || %s where id=%s and ended_at is null returning id",
        (Jsonb([turn.model_dump(exclude_none=True)]), cid),
    )


def city_key(name):
    plain = unicodedata.normalize("NFKD", name.casefold())
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^\w\s]", "", plain).split())


# Common names for the same city. Both sides are compared through city_key.
city_aliases = {
    "cdmx": "ciudad de mexico",
    "df": "ciudad de mexico",
    "mexico df": "ciudad de mexico",
    "mexico city": "ciudad de mexico",
    "ciudad de mexico cdmx": "ciudad de mexico",
    "gdl": "guadalajara",
    "guadalajara jalisco": "guadalajara",
    "mty": "monterrey",
    "monterrey nuevo leon": "monterrey",
    "bcn": "barcelona",
}


def in_service_area(city):
    def canonical(name):
        key = city_key(name)
        return city_aliases.get(key, key)

    areas = {canonical(x) for x in os.environ["SERVICE_AREAS"].split(",") if x.strip()}
    return canonical(city) in areas


class Result(BaseModel):
    summary: str
    confirmed: bool = False
    disagreements: list[str] = []
    verified: bool = False


@app.post("/conversations/{cid}/complete", dependencies=[Depends(service)])
def complete(cid: UUID, result: Result, conn=Depends(db)):
    c = one(conn, "select * from conversations where id=%s for update", (cid,))
    if c["ended_at"]:
        return {"closed": True}
    aid = c["application_id"]
    actor(conn, "system", cid)
    a = one(conn, base + " where a.id=%s for update of a", (aid,))
    d = a["details"]
    conn.execute(
        "update conversations set ended_at=now(),summary=%s,confirmed_at=case when %s then now() end,evaluation=%s where id=%s",
        (result.summary, result.confirmed, Jsonb(result.model_dump()), cid),
    )
    if a["status"] == "withdrawn":
        return {"closed": True}
    if None in d.values():
        status, decision = "pending_retry", "incomplete"
    elif not result.verified or result.disagreements or not result.confirmed:
        status, decision = "human_review", "conflict"
    elif not d["has_license"]:
        status, decision = "completed", "unqualified"
    elif not in_service_area(d["city"]):
        # A name we do not recognise may be a misspelling or a nearby town.
        status, decision = "human_review", "conflict"
    else:
        status, decision = "completed", "qualified"
    return one(
        conn,
        "update applications set status=%s,decision=%s where id=%s returning status,decision",
        (status, decision, aid),
    )


@app.post("/applications/{id}/review")
def review(
    id: UUID,
    decision: Literal["qualified", "unqualified", "incomplete"],
    conn=Depends(db),
    who=Depends(user),
):
    if who != "recruiter":
        raise HTTPException(403)
    actor(conn, who)
    return one(
        conn,
        "update applications set decision=%s,status=%s where id=%s and status='human_review' returning *",
        (decision, "pending_retry" if decision == "incomplete" else "completed", id),
    )


@app.post("/conversations/{cid}/audio")
def upload(cid: UUID, file: UploadFile, conn=Depends(db), who=Depends(user)):
    conversation(cid, conn, who)
    if (
        not file.size
        or file.size > 32 * 1024**2
        or file.file.read(4) != bytes.fromhex("1a45dfa3")
    ):
        raise HTTPException(422, "Expected a WebM recording under 32 MB")
    audio.mkdir(exist_ok=True)
    file.file.seek(0)
    with (audio / str(cid)).open("xb") as dest:
        import shutil

        shutil.copyfileobj(file.file, dest)
    conn.execute(
        "update conversations set recording_url=%s where id=%s",
        (f"/api/conversations/{cid}/audio", cid),
    )
    return {"ok": True}


@app.get("/conversations/{cid}/audio")
def recording(cid: UUID, who=Depends(user)):
    path = audio / str(cid)
    if not path.is_file():
        raise HTTPException(404)
    return FileResponse(
        path, media_type="audio/webm", headers={"Cache-Control": "private, no-store"}
    )
