-- Plan-Do-See diary. Rows are world-readable: there is no account yet.
-- workspace_key is a desk label, not an authenticated user id.

create table if not exists plans (
  id uuid primary key,
  workspace_key text not null,
  title text not null,
  period_start date not null,
  period_end date not null,
  priority text not null,
  success_criteria text not null,
  expected_minutes integer,
  carried_concentration integer,
  carried_from_plan_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists plan_revisions (
  id uuid primary key,
  plan_id uuid not null references plans (id) on delete cascade,
  revision_no integer not null,
  title text not null,
  period_start date not null,
  period_end date not null,
  priority text not null,
  success_criteria text not null,
  expected_minutes integer,
  revised_at timestamptz not null default now(),
  unique (plan_id, revision_no)
);

create table if not exists tasks (
  id uuid primary key,
  plan_id uuid not null references plans (id) on delete cascade,
  workspace_key text not null,
  title text not null,
  task_date date not null,
  deadline date,
  priority text not null,
  tags text[] not null default '{}',
  expected_minutes integer,
  note text,
  status text not null,
  progress_mark text not null,
  created_at timestamptz not null default now(),
  constraint tasks_status_chk check (status in ('todo', 'doing', 'done')),
  constraint tasks_mark_chk check (
    progress_mark in ('empty', 'half_a', 'half_mine', 'ai_draft', 'done')
  )
);

create table if not exists execution_records (
  id uuid primary key,
  task_id uuid not null references tasks (id) on delete cascade,
  plan_id uuid not null references plans (id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  actual_minutes integer not null,
  actor text not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists reflections (
  id uuid primary key,
  plan_id uuid not null unique references plans (id) on delete cascade,
  workspace_key text not null,
  completed_count integer not null,
  task_count integer not null,
  planned_day_count integer not null,
  reflected_day_count integer not null,
  unreflected_day_count integer not null,
  execution_count integer not null,
  expected_minutes integer,
  actual_minutes integer,
  concentration integer not null,
  body text not null,
  next_plan_note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists plans_workspace_idx on plans (workspace_key);
create unique index if not exists plans_carried_from_uidx on plans (carried_from_plan_id);
create index if not exists tasks_plan_idx on tasks (plan_id);
create index if not exists executions_plan_idx on execution_records (plan_id);

insert into plans (
  id, workspace_key, title, period_start, period_end, priority, success_criteria,
  expected_minutes, carried_concentration, carried_from_plan_id
) values
  (
    '11111111-1111-4111-8111-111111111111',
    'desk-self',
    '이번 주 집중 블록',
    '2026-12-08',
    '2026-12-14',
    '1',
    '평일마다 한 블록을 끝내고 실행 시간을 따로 남긴다',
    300,
    null,
    null
  ),
  (
    '33333333-3333-4333-8333-333333333333',
    'desk-self',
    '다음 주 계획',
    '2026-12-15',
    '2026-12-21',
    '1',
    '회고에서 넘어온 집중도를 다음 계획의 기준으로 둔다',
    null,
    72,
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'desk-other',
    '다른 책상의 예시 계획',
    '2026-12-08',
    '2026-12-10',
    '2',
    '예시일 뿐이며 이름이나 연락처는 없다',
    90,
    null,
    null
  );

insert into plan_revisions (
  id, plan_id, revision_no, title, period_start, period_end, priority,
  success_criteria, expected_minutes, revised_at
) values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  '11111111-1111-4111-8111-111111111111',
  1,
  '이번 주 초안',
  '2026-12-08',
  '2026-12-14',
  '2',
  '일단 적기만 한다',
  240,
  '2026-12-08 09:00:00+09'
);

insert into tasks (
  id, plan_id, workspace_key, title, task_date, deadline, priority, tags,
  expected_minutes, note, status, progress_mark
) values
  (
    '11111111-1111-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    'desk-self',
    '계획 뼈대 적기',
    '2026-12-08',
    '2026-12-08',
    '1',
    array['계획', '오전'],
    40,
    null,
    'done',
    'done'
  ),
  (
    '11111111-1111-4111-8111-000000000002',
    '11111111-1111-4111-8111-111111111111',
    'desk-self',
    '할 일을 날짜별로 나누기',
    '2026-12-09',
    '2026-12-09',
    '1',
    array['할일'],
    30,
    '',
    'done',
    'done'
  ),
  (
    '11111111-1111-4111-8111-000000000003',
    '11111111-1111-4111-8111-111111111111',
    'desk-self',
    '실행 시간 따로 남기기',
    '2026-12-10',
    '2026-12-11',
    '2',
    array[]::text[],
    0,
    '실행만 기록',
    'done',
    'done'
  ),
  (
    '11111111-1111-4111-8111-000000000004',
    '11111111-1111-4111-8111-111111111111',
    'desk-self',
    '회고 전에 남은 칸 점검',
    '2026-12-11',
    null,
    '2',
    array['회고'],
    null,
    null,
    'doing',
    'half_mine'
  ),
  (
    '11111111-1111-4111-8111-000000000005',
    '11111111-1111-4111-8111-111111111111',
    'desk-self',
    '<script>alert(1)</script>',
    '2026-12-12',
    '2026-12-14',
    '3',
    array['점검'],
    20,
    'AI 초안은 있으나 내가 확정하지 않음',
    'todo',
    'ai_draft'
  ),
  (
    '22222222-2222-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'desk-other',
    '예시 할 일',
    '2026-12-08',
    '2026-12-08',
    '2',
    array['예시'],
    45,
    null,
    'done',
    'half_a'
  ),
  (
    '22222222-2222-4222-8222-000000000002',
    '22222222-2222-4222-8222-222222222222',
    'desk-other',
    '아직 손대지 않은 칸',
    '2026-12-09',
    null,
    '3',
    array[]::text[],
    null,
    null,
    'todo',
    'empty'
  );

insert into execution_records (
  id, task_id, plan_id, started_at, ended_at, actual_minutes, actor, idempotency_key
) values
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    '11111111-1111-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    '2026-12-08 09:00:00+09',
    '2026-12-08 09:35:00+09',
    35,
    '본인',
    'seed-exec-1'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    '11111111-1111-4111-8111-000000000002',
    '11111111-1111-4111-8111-111111111111',
    '2026-12-09 10:00:00+09',
    '2026-12-09 10:28:00+09',
    28,
    '본인',
    'seed-exec-2'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
    '11111111-1111-4111-8111-000000000003',
    '11111111-1111-4111-8111-111111111111',
    '2026-12-10 14:00:00+09',
    '2026-12-10 14:15:00+09',
    15,
    '본인',
    'seed-exec-3'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4',
    '22222222-2222-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    '2026-12-08 11:00:00+09',
    '2026-12-08 11:20:00+09',
    20,
    '다른 책상',
    'seed-exec-other-1'
  );

insert into reflections (
  id, plan_id, workspace_key, completed_count, task_count, planned_day_count,
  reflected_day_count, unreflected_day_count, execution_count, expected_minutes,
  actual_minutes, concentration, body, next_plan_note
) values
  (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    '11111111-1111-4111-8111-111111111111',
    'desk-self',
    3,
    5,
    7,
    3,
    4,
    3,
    90,
    78,
    72,
    '집계만 공개한다. 이 문장은 예시이며 개인정보가 아니다.',
    '집중도 72를 다음 주 계획의 기준으로 넘긴다'
  ),
  (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
    '22222222-2222-4222-8222-222222222222',
    'desk-other',
    1,
    2,
    3,
    1,
    2,
    1,
    45,
    20,
    40,
    '다른 책상 회고. 이름과 연락처는 적지 않는다.',
    '예시 집계만 남긴다'
  );
