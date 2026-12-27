-- Where to send notifications. One row, because there is one recruiter account.
create table screening.notification_settings (
    id boolean primary key default true check (id),
    email text not null
);

-- Written in the same transaction as the result, then sent by the backend.
create table screening.notifications (
    id uuid primary key default gen_random_uuid(),
    application_id uuid not null references screening.applications(id),
    email text not null,
    subject text not null,
    body text not null,
    created_at timestamptz not null default now(),
    sent_at timestamptz,
    attempts integer not null default 0,
    next_attempt_at timestamptz not null default now()
);
create index on screening.notifications (application_id);
create index on screening.notifications (next_attempt_at) where sent_at is null;
