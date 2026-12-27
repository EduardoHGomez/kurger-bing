-- Stage says where an application is, status says what is happening there.
-- They replace the old status and decision, which mixed the two.
alter table screening.applications disable trigger log_application_changes;

alter table screening.applications add column stage text;
update screening.applications set
    stage = case status
        when 'submitted' then 'reach_out'
        when 'pending_retry' then 'reach_out'
        when 'in_progress' then 'call'
        when 'human_review' then 'review'
        else 'decision' end,
    status = case status
        when 'submitted' then 'pending'
        when 'pending_retry' then 'scheduled'
        when 'in_progress' then 'on_call'
        when 'human_review' then 'needs_review'
        when 'withdrawn' then 'withdrawn'
        else decision end;
alter table screening.applications
    drop column decision,
    alter column stage set not null,
    alter column stage set default 'reach_out',
    alter column status set default 'pending',
    add constraint stage_and_status check (
        (stage = 'reach_out' and status in ('pending', 'scheduled'))
        or (stage = 'call' and status = 'on_call')
        or (stage = 'review' and status = 'needs_review')
        or (stage = 'decision' and status in ('qualified', 'unqualified', 'withdrawn'))
    );

alter table screening.applications enable trigger log_application_changes;
