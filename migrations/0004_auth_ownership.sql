-- Add per-user ownership and PostgreSQL Row-Level Security (RLS) to all PDS tables.
-- Existing 'desk-self' rows from Assignment 6 are tagged '__legacy_desk_self__' so
-- the first authenticated user can claim them atomically; 'desk-other' rows are
-- tagged '__legacy_desk_other__' and remain inaccessible to any user.

alter table plans add column if not exists user_id text;
alter table plan_revisions add column if not exists user_id text;
alter table tasks add column if not exists user_id text;
alter table execution_records add column if not exists user_id text;
alter table reflections add column if not exists user_id text;

update plans
set user_id = case
  when workspace_key = 'desk-self' then '__legacy_desk_self__'
  else '__legacy_desk_other__'
end
where user_id is null;

update plan_revisions r
set user_id = p.user_id
from plans p
where r.plan_id = p.id
  and r.user_id is null;

update tasks t
set user_id = p.user_id
from plans p
where t.plan_id = p.id
  and t.user_id is null;

update execution_records e
set user_id = p.user_id
from plans p
where e.plan_id = p.id
  and e.user_id is null;

update reflections rf
set user_id = p.user_id
from plans p
where rf.plan_id = p.id
  and rf.user_id is null;

alter table plans alter column user_id set not null;
alter table plan_revisions alter column user_id set not null;
alter table tasks alter column user_id set not null;
alter table execution_records alter column user_id set not null;
alter table reflections alter column user_id set not null;

create index if not exists plans_user_idx on plans (user_id);
create index if not exists plan_revisions_user_idx on plan_revisions (user_id);
create index if not exists tasks_user_idx on tasks (user_id);
create index if not exists execution_records_user_idx on execution_records (user_id);
create index if not exists reflections_user_idx on reflections (user_id);

-- Enforce Row-Level Security even for table owners (Neon neondb_owner)
alter table plans enable row level security;
alter table plans force row level security;

alter table plan_revisions enable row level security;
alter table plan_revisions force row level security;

alter table tasks enable row level security;
alter table tasks force row level security;

alter table execution_records enable row level security;
alter table execution_records force row level security;

alter table reflections enable row level security;
alter table reflections force row level security;

drop policy if exists plans_user_isolation on plans;
create policy plans_user_isolation on plans
  using (
    user_id = nullif(current_setting('app.current_user_id', true), '')
    or (
      user_id = '__legacy_desk_self__'
      and current_setting('app.claim_legacy_desk', true) = 'on'
    )
  )
  with check (
    user_id = nullif(current_setting('app.current_user_id', true), '')
  );

drop policy if exists plan_revisions_user_isolation on plan_revisions;
create policy plan_revisions_user_isolation on plan_revisions
  using (
    user_id = nullif(current_setting('app.current_user_id', true), '')
    or (
      user_id = '__legacy_desk_self__'
      and current_setting('app.claim_legacy_desk', true) = 'on'
    )
  )
  with check (
    user_id = nullif(current_setting('app.current_user_id', true), '')
  );

drop policy if exists tasks_user_isolation on tasks;
create policy tasks_user_isolation on tasks
  using (
    user_id = nullif(current_setting('app.current_user_id', true), '')
    or (
      user_id = '__legacy_desk_self__'
      and current_setting('app.claim_legacy_desk', true) = 'on'
    )
  )
  with check (
    user_id = nullif(current_setting('app.current_user_id', true), '')
  );

drop policy if exists execution_records_user_isolation on execution_records;
create policy execution_records_user_isolation on execution_records
  using (
    user_id = nullif(current_setting('app.current_user_id', true), '')
    or (
      user_id = '__legacy_desk_self__'
      and current_setting('app.claim_legacy_desk', true) = 'on'
    )
  )
  with check (
    user_id = nullif(current_setting('app.current_user_id', true), '')
  );

drop policy if exists reflections_user_isolation on reflections;
create policy reflections_user_isolation on reflections
  using (
    user_id = nullif(current_setting('app.current_user_id', true), '')
    or (
      user_id = '__legacy_desk_self__'
      and current_setting('app.claim_legacy_desk', true) = 'on'
    )
  )
  with check (
    user_id = nullif(current_setting('app.current_user_id', true), '')
  );
