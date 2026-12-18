-- UNBOUND M4: deterministic scheduling.
--
-- The engine (src/server/scheduling) is a pure function; this migration adds what it
-- needs to read (external waits, locked deadlines, commitments) and what it writes:
-- one schedule_runs row per run, the run's unpinned blocks in task_schedules, the
-- recommended due dates of unlocked tasks, and milestone risk. Committed goal
-- deadlines (goals.target_date) are never written by scheduling.

-- ---------------------------------------------------------------------------
-- Inputs
-- ---------------------------------------------------------------------------
alter table public.tasks
  -- External waiting period after the task finishes before its successors can start
  -- (e.g. waiting for a reply). Up to a year.
  add column wait_minutes integer not null default 0 check (wait_minutes between 0 and 525600),
  -- A locked due date is a hard constraint the scheduler never moves. Unlocked due
  -- dates are recommendations the scheduler keeps realistic.
  add column due_locked boolean not null default false,
  add constraint task_due_locked_needs_due check (not due_locked or due_at is not null);

alter table public.milestones
  add column target_date_locked boolean not null default false,
  add constraint milestone_locked_needs_date check (not target_date_locked or target_date is not null);

-- The person sets these directly (manual overrides); the scheduler reads them.
grant update (wait_minutes, due_locked) on public.tasks to authenticated;
grant update (target_date_locked) on public.milestones to authenticated;

-- Existing commitments (meetings, appointments) take time without being a day off.
alter table public.availability_exceptions drop constraint availability_exceptions_kind_check;
alter table public.availability_exceptions
  add constraint availability_exceptions_kind_check check (kind in ('unavailable', 'extra', 'commitment'));

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (type in (
    'approval_needed', 'review_needed', 'agent_run_finished', 'agent_run_failed', 'task_due_soon',
    'milestone_at_risk', 'goal_at_risk', 'check_in', 'daily_plan', 'weekly_review', 'goal_achieved'));

-- ---------------------------------------------------------------------------
-- schedule_runs: one row per engine run, with its full report
-- ---------------------------------------------------------------------------
create table public.schedule_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ran_at timestamptz not null default now(),
  trigger text not null check (char_length(trigger) between 1 and 100),
  engine_version text not null,
  input_hash text not null,
  task_count integer not null check (task_count >= 0),
  block_count integer not null check (block_count >= 0),
  -- [{task_id, shortfall_minutes}] for tasks that don't fit (docs/DATA_MODEL.md §3.5).
  infeasible jsonb not null default '[]'::jsonb check (jsonb_typeof(infeasible) = 'array'),
  -- Goals (status, critical path, threats, alternatives), milestones, task plans,
  -- issues and proposals, exactly as the engine returned them.
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  -- Per-goal explanations ({goal_id: {headline, points, source}}); advisory text only.
  explanations jsonb not null default '{}'::jsonb check (jsonb_typeof(explanations) = 'object'),
  duration_ms integer not null check (duration_ms >= 0),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index schedule_runs_user_idx on public.schedule_runs (user_id, ran_at desc);

alter table public.schedule_runs enable row level security;
alter table public.schedule_runs force row level security;
revoke all on public.schedule_runs from anon;
-- Written only by the scheduling job (service role); users read their own runs.
create policy schedule_runs_select_own on public.schedule_runs
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.schedule_runs from authenticated;
grant select on public.schedule_runs to authenticated;

alter table public.task_schedules
  add foreign key (schedule_run_id) references public.schedule_runs (id) on delete set null;

-- ---------------------------------------------------------------------------
-- apply_schedule_run: write one engine result atomically
-- ---------------------------------------------------------------------------
-- p_blocks:     [{task_id, starts_at, ends_at, block_type}]  (unpinned, future)
-- p_task_dues:  [{task_id, due_at}]                           (recommended, unlocked tasks)
-- p_milestones: [{milestone_id, risk, set_target_date}]       (set_target_date only fills an empty, unlocked date)
create or replace function public.apply_schedule_run(
  p_user_id uuid,
  p_now timestamptz,
  p_run jsonb,
  p_blocks jsonb,
  p_task_dues jsonb,
  p_milestones jsonb
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_run_id uuid;
begin
  -- One run at a time per user, so two overlapping jobs can't interleave writes.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('schedule:' || p_user_id::text, 0));

  insert into public.schedule_runs (user_id, ran_at, trigger, engine_version, input_hash, task_count, block_count, infeasible, report, explanations, duration_ms)
  values (
    p_user_id, p_now, p_run ->> 'trigger', p_run ->> 'engine_version', p_run ->> 'input_hash',
    (p_run ->> 'task_count')::integer, jsonb_array_length(p_blocks),
    coalesce(p_run -> 'infeasible', '[]'::jsonb), p_run -> 'report',
    coalesce(p_run -> 'explanations', '{}'::jsonb), (p_run ->> 'duration_ms')::integer
  )
  returning id into v_run_id;

  -- Replace the future, unpinned, untouched blocks. Pins and past blocks stay.
  delete from public.task_schedules
   where user_id = p_user_id and not pinned and status = 'planned' and starts_at >= p_now;

  insert into public.task_schedules (user_id, task_id, starts_at, ends_at, block_type, pinned, schedule_run_id, status)
  select p_user_id, (b ->> 'task_id')::uuid, (b ->> 'starts_at')::timestamptz, (b ->> 'ends_at')::timestamptz,
         b ->> 'block_type', false, v_run_id, 'planned'
    from jsonb_array_elements(p_blocks) b
    join public.tasks t on t.id = (b ->> 'task_id')::uuid and t.user_id = p_user_id
   where t.status not in ('done', 'cancelled');

  -- Recommended deadlines, only where the person hasn't locked one.
  update public.tasks t
     set due_at = (d ->> 'due_at')::timestamptz
    from jsonb_array_elements(p_task_dues) d
   where t.id = (d ->> 'task_id')::uuid
     and t.user_id = p_user_id
     and not t.due_locked
     and t.status not in ('done', 'cancelled')
     and t.due_at is distinct from (d ->> 'due_at')::timestamptz
     and (t.start_at is null or (d ->> 'due_at')::timestamptz >= t.start_at);

  -- Status follows placement: ready ⇄ scheduled (docs/ARCHITECTURE.md §5.2).
  perform pg_catalog.set_config('unbound.transition', 'on', true);
  update public.tasks t set status = 'scheduled'
   where t.user_id = p_user_id and t.status = 'ready'
     and exists (select 1 from public.task_schedules s where s.task_id = t.id and s.ends_at > p_now and s.status = 'planned');
  update public.tasks t set status = 'ready'
   where t.user_id = p_user_id and t.status = 'scheduled'
     and not exists (select 1 from public.task_schedules s where s.task_id = t.id and s.ends_at > p_now and s.status = 'planned');
  perform pg_catalog.set_config('unbound.transition', 'off', true);

  update public.milestones m
     set risk = x ->> 'risk',
         target_date = case
           when m.target_date is null and not m.target_date_locked and (x ->> 'set_target_date') is not null
           then (x ->> 'set_target_date')::date else m.target_date end
    from jsonb_array_elements(p_milestones) x
   where m.id = (x ->> 'milestone_id')::uuid and m.user_id = p_user_id
     and (m.risk is distinct from x ->> 'risk'
          or (m.target_date is null and not m.target_date_locked and (x ->> 'set_target_date') is not null));

  insert into public.audit_logs (user_id, actor, action, subject_type, subject_id, after)
  values (p_user_id, 'system:jobs.reschedule-user', 'schedule.applied', 'schedule_run', v_run_id,
          jsonb_build_object('blocks', jsonb_array_length(p_blocks), 'input_hash', p_run ->> 'input_hash', 'trigger', p_run ->> 'trigger'));

  return v_run_id;
end;
$$;

revoke all on function public.apply_schedule_run(uuid, timestamptz, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.apply_schedule_run(uuid, timestamptz, jsonb, jsonb, jsonb, jsonb) to service_role;
