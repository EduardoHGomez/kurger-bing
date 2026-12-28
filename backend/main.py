"""Private screening API. All durable changes pass through this service."""

import hashlib
import os
import re
import secrets
import threading
import time
import unicodedata
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from datetime import date, datetime
from pathlib import Path
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from itsdangerous import BadData, URLSafeTimedSerializer
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, NonNegativeFloat

from . import notify

load_dotenv()


@asynccontextmanager
async def lifespan(_):
    stop = threading.Event()
    if notify.ready():
        threading.Thread(target=notify.work, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="Sazón · Screening", openapi_url=None, lifespan=lifespan)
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


class Notifications(BaseModel):
    email: str | None = Field(
        default=None, max_length=254, pattern=r"^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$"
    )


@app.get("/notifications")
def notifications(conn=Depends(db), who=Depends(user)):
    row = conn.execute("select email from notification_settings").fetchone()
    return {"email": row and row["email"], "ready": notify.ready()}


@app.put("/notifications")
def notifications_to(data: Notifications, conn=Depends(db), who=Depends(user)):
    """Set the address, or turn notifications off with no address."""
    conn.execute("delete from notification_settings")
    if data.email:
        conn.execute(
            "insert into notification_settings(email) values(%s)", (data.email,)
        )
    return notifications(conn, who)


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


def canonical(name):
    key = city_key(name)
    return city_aliases.get(key, key)


def in_service_area(city):
    areas = {canonical(x) for x in os.environ["SERVICE_AREAS"].split(",") if x.strip()}
    return canonical(city) in areas


countries = {
    "mexico": "MX",
    "mejico": "MX",
    "mx": "MX",
    "espana": "ES",
    "spain": "ES",
    "es": "ES",
}


def postal_cities(conn, code, country):
    """The cities a postal code covers, or none when the code does not exist."""
    # Both countries use five digits, so 28010 is Madrid and also Colima.
    known = countries.get(city_key(country or ""))
    rows = conn.execute(
        "select cities from postal_codes where code=%s and country=any(%s)",
        (code, [known] if known else ["MX", "ES"]),
    ).fetchall()
    return [city for row in rows for city in row["cities"]]


def postal_check(conn, details):
    """match, other_city or unknown. None while the code or the city is missing."""
    if not details["postal_code"] or not details["city"]:
        return None
    cities = postal_cities(conn, details["postal_code"], details["country"])
    if not cities:
        return "unknown"
    found = canonical(details["city"]) in {canonical(c) for c in cities}
    return "match" if found else "other_city"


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
    a = one(conn, base + " where a.id=%s", (id,))
    return {**a, "postal_check": postal_check(conn, a["details"])}


@app.get("/candidates/{id}/cv")
def cv(id: UUID, conn=Depends(db), who=Depends(user)):
    return one(conn, "select cv from candidates where id=%s", (id,))["cv"]


class Vector(BaseModel):
    embedding: list[float] = Field(min_length=1536, max_length=1536)


class Embedding(Vector):
    content: str
    model: str


class Search(Vector):
    query: str = Field(max_length=200)


@app.put("/applications/{id}/embedding", dependencies=[Depends(service)])
def embedding(id: UUID, data: Embedding, conn=Depends(db)):
    one(conn, "select id from applications where id=%s", (id,))
    return one(
        conn,
        """insert into application_embeddings(application_id,content,model,embedding)
      values(%s,%s,%s,%s::vector) on conflict (application_id) do update set
      content=excluded.content,model=excluded.model,embedding=excluded.embedding,
      updated_at=now() returning application_id""",
        (id, data.content, data.model, str(data.embedding)),
    )


@app.post("/search", dependencies=[Depends(service)])
def search(data: Search, conn=Depends(db)):
    """The closest applications. The exact words, such as a name, come first."""
    return conn.execute(
        """select application_id as id, 1-(embedding <=> %s::vector) as similarity,
      strpos(lower(content),lower(%s))>0 as exact
      from application_embeddings order by exact desc, similarity desc limit 20""",
        (str(data.embedding), data.query.strip()),
    ).fetchall()


class Details(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, str_min_length=1, str_max_length=120
    )
    first_name: str | None = None
    last_name: str | None = None
    country: str | None = None
    city: str | None = None
    postal_code: str | None = None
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
    if "postal_code" in changes:
        code = re.sub(r"[\s.-]", "", changes["postal_code"])
        if not re.fullmatch(r"[0-9]{5}", code):
            raise HTTPException(422, "Nothing saved. A postal code has five digits")
        country = changes.get("country") or old["country"]
        if not postal_cities(conn, code, country):
            raise HTTPException(
                422, f"Nothing saved. Postal code {code} does not exist there"
            )
        changes["postal_code"] = data.postal_code = code
    # The last place we hire where today ends, so an evening call can still say today.
    today = datetime.now(ZoneInfo("America/Tijuana")).date()
    if data.start_date and data.start_date < today:
        raise HTTPException(
            422, f"Nothing saved. {data.start_date} has passed. Ask for another date"
        )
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
            "update applications set stage='call',status='on_call' where id=%s",
            (id,),
        )
        conn.execute(
            "update conversations set confirmed_at=null where application_id=%s and ended_at is null",
            (id,),
        )
    result = {
        "success": True,
        "saved": list(changes),
        "missing": [k for k, v in updated.items() if v is None],
    }
    if {"postal_code", "city", "country"} & set(changes):
        check = postal_check(conn, updated)
        if check:
            result["postal_check"] = check
        if check == "other_city":
            cities = postal_cities(conn, updated["postal_code"], updated["country"])
            result["warning"] = (
                f"Saved, but {updated['postal_code']} belongs to "
                f"{' / '.join(cities[:3])}, not {updated['city']}. Ask which is right."
            )
        elif check == "unknown":
            result["warning"] = (
                f"Saved, but {updated['postal_code']} does not exist in "
                f"{updated['country']}. Ask for the postal code again."
            )
    return result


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
        "update applications set stage='decision',status='withdrawn' where id=%s returning *",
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
        "update applications set stage='call',status='on_call',missed_calls=0 where id=%s",
        (id,),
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


class Result(BaseModel):
    summary: str
    confirmed: bool = False
    disagreements: list[str] = []
    verified: bool = False
    # What the judge was asked and its score for each answer.
    check: dict | None = None


def fixed_rules(conn, d):
    """The checks that need no model, kept with the call for the recruiter."""
    rules = [
        {"field": k, "ok": False, "note": "Missing"} for k, v in d.items() if v is None
    ]
    if d["has_license"] is not None:
        note = "Current" if d["has_license"] else "No licence, unqualified"
        rules.append({"field": "has_license", "ok": True, "note": note})
    if d["city"]:
        ok = in_service_area(d["city"])
        note = "Hiring here" if ok else "Not a hiring city"
        rules.append({"field": "city", "ok": ok, "note": note})
    if check := postal_check(conn, d):
        cities = postal_cities(conn, d["postal_code"], d["country"])
        note = {
            "match": "Matches the city",
            "other_city": "Belongs to " + ", ".join(cities[:2]),
            "unknown": "Does not exist",
        }[check]
        rules.append({"field": "postal_code", "ok": check == "match", "note": note})
    return rules


@app.post("/conversations/{cid}/complete", dependencies=[Depends(service)])
def complete(cid: UUID, result: Result, conn=Depends(db)):
    c = one(conn, "select * from conversations where id=%s for update", (cid,))
    if c["ended_at"]:
        return {"closed": True}
    aid = c["application_id"]
    actor(conn, "system", cid)
    a = one(conn, base + " where a.id=%s for update of a", (aid,))
    d = a["details"]
    evaluation = {**result.model_dump(), "rules": fixed_rules(conn, d)}
    conn.execute(
        "update conversations set ended_at=now(),summary=%s,confirmed_at=case when %s then now() end,evaluation=%s where id=%s",
        (result.summary, result.confirmed, Jsonb(evaluation), cid),
    )
    if a["status"] == "withdrawn":
        return {"closed": True}
    missing = {k for k, v in d.items() if v is None}
    # Calling again would not help someone who does not know their postal code.
    if missing - {"postal_code"}:
        stage, status = "reach_out", "scheduled"
    elif not result.verified or result.disagreements or not result.confirmed:
        stage, status = "review", "needs_review"
    elif not d["has_license"]:
        stage, status = "decision", "unqualified"
    elif not in_service_area(d["city"]) or postal_check(conn, d) != "match":
        # An unrecognised name may be a misspelling or a nearby town. A person also
        # checks a postal code that is missing or belongs to another city.
        stage, status = "review", "needs_review"
    else:
        stage, status = "decision", "qualified"
    name = " ".join(x for x in (d["first_name"], d["last_name"]) if x)
    notify.queue(conn, aid, name, status, result.summary)
    return one(
        conn,
        "update applications set stage=%s,status=%s where id=%s returning stage,status",
        (stage, status, aid),
    )


@app.post("/applications/{id}/review")
def review(
    id: UUID,
    status: Literal["qualified", "unqualified", "scheduled"],
    conn=Depends(db),
    who=Depends(user),
):
    if who != "recruiter":
        raise HTTPException(403)
    actor(conn, who)
    return one(
        conn,
        "update applications set stage=%s,status=%s where id=%s and stage='review' returning *",
        ("reach_out" if status == "scheduled" else "decision", status, id),
    )


@app.post("/applications/{id}/missed-call")
def missed_call(id: UUID, conn=Depends(db), who=Depends(user)):
    """Nobody answered. Try again later, or stop after five in a row."""
    if lock_app(conn, id)["stage"] != "reach_out":
        raise HTTPException(409, "This application is not waiting for a call")
    actor(conn, who)
    return one(
        conn,
        """update applications set missed_calls=missed_calls+1,
          stage=case when missed_calls+1>=5 then 'decision' else 'reach_out' end,
          status=case when missed_calls+1>=5 then 'unreachable' else 'scheduled' end
          where id=%s returning *""",
        (id,),
    )


@app.post("/conversations/{cid}/audio")
def upload(cid: UUID, file: UploadFile, conn=Depends(db), who=Depends(user)):
    conversation(cid, conn, who)
    # The browser sends WebM. Phone calls arrive from the agent as WAV.
    limit = {b"\x1a\x45\xdf\xa3": 32, b"RIFF": 100}.get(file.file.read(4), 0)
    if not file.size or file.size > limit * 1024**2:
        raise HTTPException(422, "Expected WebM under 32 MB or WAV under 100 MB")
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
    with path.open("rb") as f:
        kind = "wav" if f.read(4) == b"RIFF" else "webm"
    return FileResponse(
        path,
        media_type="audio/" + kind,
        filename="call." + kind,
        content_disposition_type="inline",
        headers={"Cache-Control": "private, no-store"},
    )
