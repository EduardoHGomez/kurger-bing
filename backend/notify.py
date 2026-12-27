"""Email notifications. The result and its message are saved together, then sent."""

import logging
import os
import smtplib
import ssl
import threading
from contextlib import contextmanager
from email.message import EmailMessage

import psycopg
from psycopg.rows import dict_row

log = logging.getLogger("uvicorn.error")
max_attempts = 5
# Only the results a recruiter acts on.
subjects = {"qualified": "Ready to hire", "needs_review": "Needs your review"}


def ready():
    return bool(os.getenv("SMTP_HOST") and os.getenv("SMTP_FROM"))


def queue(conn, aid, name, status, summary):
    if status not in subjects or not ready():
        return
    link = os.getenv("APP_URL", "http://127.0.0.1:3000") + f"/applications/{aid}"
    conn.execute(
        """insert into notifications(application_id,email,subject,body)
      select %s,email,%s,%s from notification_settings""",
        (
            aid,
            # A line break would end the subject early.
            " ".join(f"{subjects[status]}: {name}".split()),
            f"{summary}\n\n{link}\n",
        ),
    )


@contextmanager
def mailbox():
    host, port = os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT") or 587)
    kind = smtplib.SMTP_SSL if port == 465 else smtplib.SMTP
    with kind(host, port, timeout=15) as smtp:
        smtp.ehlo()
        if smtp.has_extn("starttls"):
            smtp.starttls()
            smtp.ehlo()
        if os.getenv("SMTP_USER"):
            if not isinstance(smtp.sock, ssl.SSLSocket):
                raise smtplib.SMTPException("Refusing to log in without encryption")
            smtp.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        yield smtp


def deliver(row):
    message = EmailMessage()
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = row["email"]
    message["Subject"] = row["subject"]
    message.set_content(row["body"])
    with mailbox() as smtp:
        smtp.send_message(message)


def send_next(conn):
    """Send one message. False when nothing is due."""
    with conn.transaction():
        # Another worker skips a row that is being sent.
        row = conn.execute(
            """select * from notifications where sent_at is null and attempts<%s
          and next_attempt_at<=now() order by next_attempt_at limit 1
          for update skip locked""",
            (max_attempts,),
        ).fetchone()
        if not row:
            return False
        try:
            deliver(row)
        except (OSError, smtplib.SMTPException, ValueError) as exc:
            log.warning("Notification not sent: %s", type(exc).__name__)
            conn.execute(
                """update notifications set attempts=attempts+1,
              next_attempt_at=now()+interval '1 minute'*power(2,attempts) where id=%s""",
                (row["id"],),
            )
        else:
            conn.execute(
                "update notifications set sent_at=now(),attempts=attempts+1 where id=%s",
                (row["id"],),
            )
        return True


def work(stop: threading.Event):
    while not stop.wait(5):
        try:
            with psycopg.connect(
                os.environ["DATABASE_URL"],
                row_factory=dict_row,
                autocommit=True,
                options="-c search_path=screening",
            ) as conn:
                while not stop.is_set() and send_next(conn):
                    pass
        except psycopg.Error as exc:
            log.warning("Notifications paused: %s", type(exc).__name__)
