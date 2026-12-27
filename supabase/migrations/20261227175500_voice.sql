alter table screening.application_details add column country text;
alter table screening.conversations
    add column model text,
    add column ended_at timestamptz,
    add column confirmed_at timestamptz,
    add column evaluation jsonb;
alter table screening.application_logs
    add column conversation_id uuid references screening.conversations(id),
    add column offset_ms integer;
create unique index one_active_conversation on screening.conversations(application_id) where ended_at is null;
create function screening.log_context() returns trigger language plpgsql as $$
begin
    new.conversation_id := nullif(current_setting('screening.conversation_id',true),'')::uuid;
    new.offset_ms := nullif(current_setting('screening.offset_ms',true),'')::integer;
    return new;
end;
$$;
create trigger log_context before insert on screening.application_logs
for each row execute function screening.log_context();
