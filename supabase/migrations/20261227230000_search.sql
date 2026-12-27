-- Search by meaning. One vector per application, built from its fields and summary.
-- The extension lives here because the backend only looks in this schema.
create extension if not exists vector with schema screening;

create table screening.application_embeddings (
    application_id uuid primary key references screening.applications(id),
    content text not null,
    model text not null,
    embedding screening.vector(1536) not null,
    updated_at timestamptz not null default now()
);
