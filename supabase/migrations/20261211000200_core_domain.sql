-- UNBOUND M1: core domain tables. See docs/DATA_MODEL.md §3.
-- Every user-owned table carries user_id; children reference parents with composite
-- (id, user_id) foreign keys so a row can never point at another user's data.
--
-- Custom SQLSTATEs raised by this schema (mapped in src/server/errors.ts):
--   UB001 cycle_detected      UB002 invalid_transition
--   UB003 guard_failed        UB004 version_conflict
--   UB005 invalid_reference

-- ---------------------------------------------------------------------------
-- Allow composite FKs into the M0 tables
-- ---------------------------------------------------------------------------
alter table public.availability_windows add constraint availability_windows_id_user_key unique (id, user_id);

-- ---------------------------------------------------------------------------
-- availability_exceptions
-- ---------------------------------------------------------------------------
create table public.availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  kind text not null check (kind in ('unavailable', 'extra')),
  suppress_accountability boolean not null default true,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_exception_order check (ends_at > starts_at)
);
create index availability_exceptions_user_idx on public.availability_exceptions (user_id, starts_at);

-- ---------------------------------------------------------------------------
-- integrations (no integration is offered until it works; tokens live in Vault)
-- ---------------------------------------------------------------------------
create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('google_calendar', 'gmail', 'outlook_calendar', 'notion', 'slack')),
  status text not null default 'connected' check (status in ('connected', 'revoked', 'error')),
  scopes text[] not null default '{}',
  external_account_id text not null,
  vault_secret_id uuid,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider, external_account_id)
);

-- ---------------------------------------------------------------------------
-- goals
-- ---------------------------------------------------------------------------
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null default 1,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text check (char_length(description) <= 5000),
  desired_outcome text check (char_length(desired_outcome) <= 2000),
  motivation text check (char_length(motivation) <= 2000),
  target_date date,
  priority smallint not null default 3 check (priority between 1 and 5),
  status text not null default 'draft'
    check (status in ('draft', 'planning', 'active', 'paused', 'achieved', 'abandoned')),
  achieved_at timestamptz,
  source text not null default 'manual' check (source in ('onboarding', 'manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  constraint goal_achieved_at check ((status = 'achieved') = (achieved_at is not null))
);
create index goals_user_status_idx on public.goals (user_id, status);

-- ---------------------------------------------------------------------------
-- conversations / messages
-- ---------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal_id uuid,
  task_id uuid,
  kind text not null check (kind in ('goal_intake', 'coaching', 'task')),
  title text check (char_length(title) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade
);
create index conversations_user_idx on public.conversations (user_id, updated_at desc);
create index conversations_goal_idx on public.conversations (goal_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null check (char_length(content) between 1 and 20000),
  metadata jsonb not null default '{}'::jsonb,
  agent_run_id uuid,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, user_id) references public.conversations (id, user_id) on delete cascade
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- milestones
-- ---------------------------------------------------------------------------
create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal_id uuid not null,
  version integer not null default 1,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text check (char_length(description) <= 5000),
  target_date date,
  position integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'done', 'cancelled')),
  risk text not null default 'on_track' check (risk in ('on_track', 'at_risk', 'late')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade
);
create index milestones_goal_idx on public.milestones (goal_id, position);
create index milestones_user_idx on public.milestones (user_id);

-- ---------------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null default 1,
  goal_id uuid,
  milestone_id uuid,
  parent_task_id uuid,
  title text not null check (char_length(trim(title)) between 1 and 300),
  description text check (char_length(description) <= 10000),
  desired_outcome text check (char_length(desired_outcome) <= 2000),
  definition_of_done text check (char_length(definition_of_done) <= 2000),
  kind text not null default 'action' check (kind in ('action', 'research', 'draft', 'review')),
  execution_owner text not null default 'human' check (execution_owner in ('human', 'ai', 'collaborative')),
  priority smallint not null default 3 check (priority between 1 and 5),
  status text not null default 'draft'
    check (status in ('draft', 'ready', 'scheduled', 'in_progress', 'awaiting_review', 'done', 'cancelled')),
  estimated_human_minutes integer check (estimated_human_minutes between 0 and 100000),
  estimated_ai_minutes integer check (estimated_ai_minutes between 0 and 100000),
  start_at timestamptz,
  due_at timestamptz,
  research_required boolean not null default false,
  research_requirements jsonb,
  agent_instructions jsonb,
  energy text not null default 'medium' check (energy in ('low', 'medium', 'high')),
  pending_approval_id uuid,
  deferral_count integer not null default 0 check (deferral_count >= 0),
  started_at timestamptz,
  completed_at timestamptz,
  created_by text not null default 'user' check (created_by ~ '^(user|agent:[a-z_]+)$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade,
  foreign key (milestone_id, user_id) references public.milestones (id, user_id) on delete set null (milestone_id),
  foreign key (parent_task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  constraint task_not_own_parent check (parent_task_id is null or parent_task_id <> id),
  constraint task_dates_order check (due_at is null or start_at is null or due_at >= start_at),
  constraint task_milestone_needs_goal check (milestone_id is null or goal_id is not null),
  constraint task_research_requirements_shape check (
    research_requirements is null or (
      jsonb_typeof(research_requirements) = 'object'
      and research_requirements ? 'question'
      and char_length(research_requirements ->> 'question') between 1 and 2000
    )
  ),
  constraint task_completed_at check ((status = 'done') = (completed_at is not null))
);
create index tasks_user_status_idx on public.tasks (user_id, status);
create index tasks_user_due_idx on public.tasks (user_id, due_at);
create index tasks_goal_idx on public.tasks (goal_id);
create index tasks_milestone_idx on public.tasks (milestone_id);
create index tasks_parent_idx on public.tasks (parent_task_id);

alter table public.conversations
  add foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade;

-- Structural rules that span rows: milestone/goal agreement and one level of subtasks.
create or replace function public.tasks_check_structure()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent public.tasks;
  v_milestone_goal uuid;
begin
  if new.milestone_id is not null then
    select goal_id into v_milestone_goal from public.milestones where id = new.milestone_id;
    if v_milestone_goal is distinct from new.goal_id then
      raise exception 'The milestone belongs to a different goal.' using errcode = 'UB005';
    end if;
  end if;

  if new.parent_task_id is not null then
    select * into v_parent from public.tasks where id = new.parent_task_id;
    if v_parent.parent_task_id is not null then
      raise exception 'Subtasks can only be one level deep.' using errcode = 'UB005';
    end if;
    if v_parent.goal_id is distinct from new.goal_id then
      raise exception 'A subtask must belong to the same goal as its parent.' using errcode = 'UB005';
    end if;
    if exists (select 1 from public.tasks where parent_task_id = new.id) then
      raise exception 'A task with subtasks cannot itself become a subtask.' using errcode = 'UB005';
    end if;
  end if;
  return new;
end;
$$;

create trigger tasks_check_structure
  before insert or update of goal_id, milestone_id, parent_task_id on public.tasks
  for each row execute function public.tasks_check_structure();

-- ---------------------------------------------------------------------------
-- task_dependencies (finish-to-start, acyclic)
-- ---------------------------------------------------------------------------
create table public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  predecessor_id uuid not null,
  successor_id uuid not null,
  created_at timestamptz not null default now(),
  unique (predecessor_id, successor_id),
  constraint dependency_not_self check (predecessor_id <> successor_id),
  foreign key (predecessor_id, user_id) references public.tasks (id, user_id) on delete cascade,
  foreign key (successor_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index task_dependencies_successor_idx on public.task_dependencies (successor_id);
create index task_dependencies_user_idx on public.task_dependencies (user_id);

-- Reject any edge that would close a cycle. A per-user advisory lock serializes
-- concurrent inserts so two transactions cannot each add half of a cycle.
create or replace function public.task_dependencies_prevent_cycle()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_cycle boolean;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('task_dependencies:' || new.user_id::text, 0));

  -- Is predecessor reachable from successor by following existing edges forward?
  with recursive reach(task_id) as (
    select d.successor_id from public.task_dependencies d
     where d.predecessor_id = new.successor_id and d.id is distinct from new.id
    union
    select d.successor_id from public.task_dependencies d
      join reach r on d.predecessor_id = r.task_id
     where d.id is distinct from new.id
  )
  select exists (select 1 from reach where task_id = new.predecessor_id) into v_cycle;

  if v_cycle then
    raise exception 'This dependency would create a cycle.' using errcode = 'UB001';
  end if;
  return new;
end;
$$;

create trigger task_dependencies_prevent_cycle
  before insert or update of predecessor_id, successor_id on public.task_dependencies
  for each row execute function public.task_dependencies_prevent_cycle();

-- Readiness is derived from dependencies, never stored (docs/ARCHITECTURE.md §5.2).
create view public.task_readiness
with (security_invoker = true)
as
select
  t.id as task_id,
  t.user_id,
  t.status,
  count(d.id) filter (where p.status <> 'done') as unmet_predecessor_count,
  (t.status in ('ready', 'scheduled') and count(d.id) filter (where p.status <> 'done') = 0) as is_actionable,
  (t.status not in ('done', 'cancelled') and count(d.id) filter (where p.status <> 'done') > 0) as is_blocked
from public.tasks t
left join public.task_dependencies d on d.successor_id = t.id
left join public.tasks p on p.id = d.predecessor_id
group by t.id, t.user_id, t.status;

-- ---------------------------------------------------------------------------
-- task_schedules
-- ---------------------------------------------------------------------------
create table public.task_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  block_type text not null default 'work' check (block_type in ('work', 'review')),
  pinned boolean not null default false,
  schedule_run_id uuid,
  status text not null default 'planned' check (status in ('planned', 'started', 'missed', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedule_order check (ends_at > starts_at),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index task_schedules_user_time_idx on public.task_schedules (user_id, starts_at);
create index task_schedules_task_idx on public.task_schedules (task_id);

-- ---------------------------------------------------------------------------
-- task_resources (inputs) and task_artifacts (outputs)
-- ---------------------------------------------------------------------------
create table public.task_resources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid not null,
  resource_type text not null check (resource_type in ('link', 'file', 'note', 'contact', 'source')),
  title text not null check (char_length(trim(title)) between 1 and 300),
  url text check (url ~* '^https?://' and char_length(url) <= 2048),
  storage_path text check (storage_path ~ '^[0-9a-f-]{36}/'),
  content text check (char_length(content) <= 20000),
  added_by text not null default 'user' check (added_by ~ '^(user|agent:[a-z_]+)$'),
  agent_run_id uuid,
  fetched_at timestamptz,
  excluded boolean not null default false,
  exclusion_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  constraint resource_has_payload check (
    case resource_type
      when 'link' then url is not null
      when 'source' then url is not null
      when 'file' then storage_path is not null
      else true
    end
  ),
  constraint resource_file_path_owned check (storage_path is null or split_part(storage_path, '/', 1) = user_id::text)
);
create index task_resources_task_idx on public.task_resources (task_id);
create index task_resources_user_idx on public.task_resources (user_id);

create table public.task_artifacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid not null,
  agent_run_id uuid,
  artifact_type text not null check (artifact_type in ('research_report', 'document', 'checklist', 'plan_proposal')),
  title text not null check (char_length(trim(title)) between 1 and 300),
  content_md text not null default '' check (char_length(content_md) <= 200000),
  data jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index task_artifacts_task_idx on public.task_artifacts (task_id);
create index task_artifacts_user_idx on public.task_artifacts (user_id);

-- ---------------------------------------------------------------------------
-- criteria (goal outcome criteria + milestone/task completion criteria)
-- ---------------------------------------------------------------------------
create table public.criteria (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null default 1,
  scope text not null check (scope in ('goal', 'milestone', 'task')),
  goal_id uuid,
  milestone_id uuid,
  task_id uuid,
  description text not null check (char_length(trim(description)) between 1 and 1000),
  criterion_type text not null default 'boolean' check (criterion_type in ('boolean', 'metric', 'artifact')),
  metric_target numeric,
  metric_unit text check (char_length(metric_unit) <= 40),
  metric_comparator text check (metric_comparator in ('gte', 'lte', 'eq')),
  verification_method text not null default 'self_attest'
    check (verification_method in ('self_attest', 'evidence', 'metric', 'ai_assisted')),
  required boolean not null default true,
  status text not null default 'unverified'
    check (status in ('unverified', 'pending_verification', 'verified', 'rejected', 'waived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade,
  foreign key (milestone_id, user_id) references public.milestones (id, user_id) on delete cascade,
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  constraint criteria_scope_parent check (
    (scope = 'goal' and goal_id is not null and milestone_id is null and task_id is null) or
    (scope = 'milestone' and milestone_id is not null and goal_id is null and task_id is null) or
    (scope = 'task' and task_id is not null and goal_id is null and milestone_id is null)
  ),
  constraint criteria_metric_fields check (
    (criterion_type = 'metric') = (metric_target is not null and metric_comparator is not null)
  ),
  constraint criteria_metric_method check (verification_method <> 'metric' or criterion_type = 'metric')
);
create index criteria_goal_idx on public.criteria (goal_id) where goal_id is not null;
create index criteria_milestone_idx on public.criteria (milestone_id) where milestone_id is not null;
create index criteria_task_idx on public.criteria (task_id) where task_id is not null;
create index criteria_user_idx on public.criteria (user_id);

-- ---------------------------------------------------------------------------
-- completion_evidence
-- ---------------------------------------------------------------------------
create table public.completion_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  criterion_id uuid not null,
  task_id uuid,
  evidence_type text not null check (evidence_type in ('file', 'link', 'note', 'metric', 'artifact')),
  storage_path text check (storage_path ~ '^[0-9a-f-]{36}/'),
  url text check (url ~* '^https?://' and char_length(url) <= 2048),
  url_title text check (char_length(url_title) <= 300),
  note text check (char_length(note) <= 10000),
  metric_value numeric,
  task_artifact_id uuid,
  submitted_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (criterion_id, user_id) references public.criteria (id, user_id) on delete cascade,
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete set null (task_id),
  foreign key (task_artifact_id, user_id) references public.task_artifacts (id, user_id) on delete set null (task_artifact_id),
  constraint evidence_has_payload check (
    case evidence_type
      when 'file' then storage_path is not null
      when 'link' then url is not null
      when 'note' then note is not null
      when 'metric' then metric_value is not null
      when 'artifact' then task_artifact_id is not null
    end
  ),
  constraint evidence_file_path_owned check (storage_path is null or split_part(storage_path, '/', 1) = user_id::text)
);
create index completion_evidence_criterion_idx on public.completion_evidence (criterion_id);
create index completion_evidence_user_idx on public.completion_evidence (user_id);

-- ---------------------------------------------------------------------------
-- verifications (append-only decision log)
-- ---------------------------------------------------------------------------
create table public.verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  criterion_id uuid not null,
  kind text not null check (kind in ('ai_assessment', 'decision')),
  verdict text not null,
  rationale text check (char_length(rationale) <= 5000),
  evidence_ids uuid[] not null default '{}',
  decided_by text not null check (decided_by in ('user', 'agent:verifier', 'system')),
  agent_run_id uuid,
  overrides_ai boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (criterion_id, user_id) references public.criteria (id, user_id) on delete cascade,
  constraint verification_verdict check (
    (kind = 'ai_assessment' and verdict in ('meets', 'does_not_meet', 'insufficient') and decided_by = 'agent:verifier') or
    (kind = 'decision' and verdict in ('verified', 'rejected', 'unverified') and decided_by in ('user', 'system'))
  )
);
create index verifications_criterion_idx on public.verifications (criterion_id, created_at desc);
create index verifications_user_idx on public.verifications (user_id);

-- ---------------------------------------------------------------------------
-- agent_runs / agent_actions
-- ---------------------------------------------------------------------------
create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  agent text not null check (agent in ('planner', 'researcher', 'drafter', 'replanner', 'verifier')),
  task_id uuid,
  goal_id uuid,
  criterion_id uuid,
  trigger text not null check (char_length(trigger) between 1 and 100),
  idempotency_key text not null unique,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  cancel_requested boolean not null default false,
  budget jsonb not null default '{}'::jsonb,
  usage jsonb not null default '{}'::jsonb,
  result jsonb,
  error jsonb,
  provider text,
  model text,
  prompt_version text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade,
  foreign key (criterion_id, user_id) references public.criteria (id, user_id) on delete cascade
);
create index agent_runs_user_idx on public.agent_runs (user_id, created_at desc);
create index agent_runs_task_idx on public.agent_runs (task_id);

create table public.agent_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  agent_run_id uuid not null,
  seq integer not null check (seq >= 0),
  action_type text not null check (action_type in ('llm_call', 'tool_call', 'validation', 'repair')),
  tool_name text,
  permission_class text check (permission_class in ('read', 'internal_write', 'consequential')),
  input jsonb not null default '{}'::jsonb,
  output_summary jsonb not null default '{}'::jsonb,
  status text not null check (status in ('ok', 'error')),
  tokens_in integer not null default 0 check (tokens_in >= 0),
  tokens_out integer not null default 0 check (tokens_out >= 0),
  cost_usd numeric(10, 6) not null default 0 check (cost_usd >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  created_at timestamptz not null default now(),
  unique (agent_run_id, seq),
  foreign key (agent_run_id, user_id) references public.agent_runs (id, user_id) on delete cascade,
  constraint tool_call_has_tool check (action_type <> 'tool_call' or (tool_name is not null and permission_class is not null))
);
create index agent_actions_user_created_idx on public.agent_actions (user_id, created_at);

-- Late foreign keys to agent_runs
alter table public.messages add foreign key (agent_run_id) references public.agent_runs (id) on delete set null;
alter table public.task_resources add foreign key (agent_run_id) references public.agent_runs (id) on delete set null;
alter table public.task_artifacts add foreign key (agent_run_id) references public.agent_runs (id) on delete set null;
alter table public.verifications add foreign key (agent_run_id) references public.agent_runs (id) on delete set null;

-- ---------------------------------------------------------------------------
-- approval_requests
-- ---------------------------------------------------------------------------
create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null default 1,
  action_type text not null check (action_type in (
    'apply_plan', 'apply_replan', 'change_target_date', 'bulk_cancel', 'waive_criterion',
    'accept_ai_verification', 'assign_to_ai', 'create_subtasks')),
  target_type text not null check (target_type in ('goal', 'milestone', 'task', 'criterion')),
  target_id uuid not null,
  target_version integer not null,
  payload jsonb not null,
  edited_payload jsonb,
  diff jsonb not null default '[]'::jsonb,
  rationale text check (char_length(rationale) <= 5000),
  risk_level text not null default 'medium' check (risk_level in ('low', 'medium', 'high')),
  requested_by text not null check (requested_by ~ '^(system|agent:[a-z_]+)$'),
  agent_run_id uuid references public.agent_runs (id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'approved_with_edits', 'rejected', 'expired', 'stale')),
  expires_at timestamptz not null default (now() + interval '7 days'),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  constraint approval_decided_at check ((status = 'pending') = (decided_at is null))
);
create index approval_requests_user_status_idx on public.approval_requests (user_id, status, created_at desc);
create index approval_requests_target_idx on public.approval_requests (target_type, target_id);

alter table public.tasks
  add foreign key (pending_approval_id, user_id) references public.approval_requests (id, user_id) on delete set null (pending_approval_id);

-- ---------------------------------------------------------------------------
-- check_ins
-- ---------------------------------------------------------------------------
create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal_id uuid,
  task_id uuid,
  check_in_type text not null check (check_in_type in ('scheduled', 'missed_work', 'weekly_review')),
  prompt text not null check (char_length(prompt) between 1 and 2000),
  options jsonb not null default '[]'::jsonb,
  response text check (response in ('reschedule', 'shrink', 'split', 'hand_to_ai', 'drop', 'replan')),
  response_note text check (char_length(response_note) <= 2000),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade,
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade,
  constraint check_in_response_time check ((response is null) = (responded_at is null))
);
create index check_ins_user_idx on public.check_ins (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in (
    'approval_needed', 'review_needed', 'agent_run_finished', 'agent_run_failed', 'task_due_soon',
    'milestone_at_risk', 'check_in', 'daily_plan', 'weekly_review', 'goal_achieved')),
  title text not null check (char_length(title) between 1 and 200),
  body text check (char_length(body) <= 2000),
  link_path text check (link_path ~ '^/[^/]'),
  subject_type text,
  subject_id uuid,
  dedup_key text not null,
  urgency text not null default 'normal' check (urgency in ('normal', 'high')),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedup_key)
);
create index notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;

-- ---------------------------------------------------------------------------
-- outbox_events (service role only)
-- ---------------------------------------------------------------------------
create table public.outbox_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event_name text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  dispatched_at timestamptz,
  attempts integer not null default 0
);
create index outbox_events_pending_idx on public.outbox_events (created_at) where dispatched_at is null;

-- ---------------------------------------------------------------------------
-- audit_logs: link to approvals/agent runs now that they exist
-- ---------------------------------------------------------------------------
alter table public.audit_logs add foreign key (agent_run_id) references public.agent_runs (id) on delete set null;
alter table public.audit_logs add foreign key (approval_request_id) references public.approval_requests (id) on delete set null;

-- ---------------------------------------------------------------------------
-- updated_at + version triggers
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'availability_exceptions', 'integrations', 'goals', 'conversations', 'milestones', 'tasks',
    'task_schedules', 'task_resources', 'task_artifacts', 'criteria', 'agent_runs', 'approval_requests'
  ] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_set_updated_at', t);
  end loop;
  foreach t in array array['goals', 'milestones', 'tasks', 'criteria', 'approval_requests'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.bump_version()', t || '_bump_version', t);
  end loop;
end;
$$;
