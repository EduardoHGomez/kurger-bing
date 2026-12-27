-- FastAPI connects directly to Postgres. Keep screening data outside the public API.
create schema screening;

create table screening.candidates (
    id uuid primary key default gen_random_uuid(),
    phone_number text,
    created_at timestamptz not null default now()
);

create table screening.applications (
    id uuid primary key default gen_random_uuid(),
    candidate_id uuid not null references screening.candidates(id),
    status text not null default 'submitted',
    decision text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- An unanswered question stays NULL. Empty experience ({}) means none.
create table screening.application_details (
    application_id uuid primary key references screening.applications(id),
    first_name text,
    last_name text,
    has_license boolean,
    city text,
    availability text check (availability in ('full-time', 'part-time', 'weekends')),
    preferred_schedule text check (preferred_schedule in ('morning', 'afternoon', 'evening', 'flexible')),
    delivery_experience jsonb check (jsonb_typeof(delivery_experience) = 'object'),
    start_date date,
    updated_at timestamptz not null default now()
);

create table screening.conversations (
    id uuid primary key default gen_random_uuid(),
    application_id uuid not null references screening.applications(id),
    transcript jsonb not null default '[]' check (jsonb_typeof(transcript) = 'array'),
    summary text,
    recording_url text,
    created_at timestamptz not null default now()
);

create table screening.application_logs (
    id uuid primary key default gen_random_uuid(),
    application_id uuid not null references screening.applications(id),
    field_name text not null,
    previous_value jsonb,
    new_value jsonb,
    actor text not null,
    created_at timestamptz not null default clock_timestamp()
);

create index on screening.applications (candidate_id);
create index on screening.conversations (application_id, created_at);
create index on screening.application_logs (application_id, created_at);

create function screening.initialize_application() returns trigger
language plpgsql as $$
begin
    insert into screening.application_details (application_id) values (new.id);
    return new;
end;
$$;

create trigger initialize_application after insert on screening.applications
for each row execute function screening.initialize_application();

-- The backend can set screening.actor locally within the transaction.
create function screening.log_changes() returns trigger
language plpgsql as $$
begin
    new.updated_at := clock_timestamp();
    insert into screening.application_logs
        (application_id, field_name, previous_value, new_value, actor)
    select coalesce(to_jsonb(new)->>'application_id', to_jsonb(new)->>'id')::uuid,
           key, to_jsonb(old)->key, value,
           coalesce(nullif(current_setting('screening.actor', true), ''), current_user)
    from jsonb_each(to_jsonb(new))
    where key not in ('updated_at', 'created_at', 'id', 'application_id')
      and value is distinct from to_jsonb(old)->key;
    return new;
end;
$$;

create trigger log_application_changes before update on screening.applications
for each row execute function screening.log_changes();

create trigger log_detail_changes before update on screening.application_details
for each row execute function screening.log_changes();
