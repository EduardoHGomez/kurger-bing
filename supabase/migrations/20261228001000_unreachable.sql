-- Five missed calls in a row end the application as unreachable.
alter table screening.applications
    add column missed_calls integer not null default 0,
    drop constraint stage_and_status,
    add constraint stage_and_status check (
        (stage = 'reach_out' and status in ('pending', 'scheduled'))
        or (stage = 'call' and status = 'on_call')
        or (stage = 'review' and status = 'needs_review')
        or (stage = 'decision' and status in ('qualified', 'unqualified', 'unreachable', 'withdrawn'))
    );
