-- UNBOUND M1: transactional state transitions with optimistic concurrency.
-- Each function locks the row, checks the caller's expected version, validates the
-- transition and its guards, applies side effects and writes the audit log, all in
-- one transaction. Functions are SECURITY INVOKER, so RLS still applies.

-- ---------------------------------------------------------------------------
-- Status columns change only through the transition functions below.
-- The functions set a transaction-local flag around their own writes; a trigger
-- rejects any other status write (direct UPDATE, or INSERT with a non-initial
-- status). PostgREST exposes only the public schema, so clients cannot call
-- pg_catalog.set_config to set the flag themselves.
-- ---------------------------------------------------------------------------
create or replace function public.guard_status_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_initial text := tg_argv[0];
  v_in_transition boolean := coalesce(current_setting('unbound.transition', true), '') = 'on';
begin
  if v_in_transition or current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' and new.status is distinct from v_initial then
    raise exception 'New % rows must start as %.', tg_table_name, v_initial using errcode = 'UB002';
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    raise exception 'Use the % transition to change status.', tg_table_name using errcode = 'UB002';
  end if;
  return new;
end;
$$;

create trigger tasks_guard_status before insert or update of status on public.tasks
  for each row execute function public.guard_status_change('draft');
create trigger goals_guard_status before insert or update of status on public.goals
  for each row execute function public.guard_status_change('draft');
create trigger milestones_guard_status before insert or update of status on public.milestones
  for each row execute function public.guard_status_change('pending');
create trigger criteria_guard_status before insert or update of status on public.criteria
  for each row execute function public.guard_status_change('unverified');

-- ---------------------------------------------------------------------------
-- Task transitions
-- ---------------------------------------------------------------------------
create or replace function public.task_transition_allowed(p_from text, p_to text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (p_from, p_to) in (
    ('draft', 'ready'), ('draft', 'cancelled'),
    ('ready', 'draft'), ('ready', 'scheduled'), ('ready', 'in_progress'), ('ready', 'cancelled'),
    ('scheduled', 'ready'), ('scheduled', 'in_progress'), ('scheduled', 'cancelled'),
    ('in_progress', 'ready'), ('in_progress', 'awaiting_review'), ('in_progress', 'done'), ('in_progress', 'cancelled'),
    ('awaiting_review', 'in_progress'), ('awaiting_review', 'ready'), ('awaiting_review', 'done'), ('awaiting_review', 'cancelled'),
    ('done', 'ready'),
    ('cancelled', 'draft')
  );
$$;

create or replace function public.transition_task(p_task_id uuid, p_to_status text, p_expected_version integer)
returns public.tasks
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_task public.tasks;
  v_result public.tasks;
  v_missing text[] := '{}';
begin
  select * into v_task from public.tasks where id = p_task_id for update;
  if v_task.id is null then
    raise exception 'Task not found.' using errcode = 'P0002';
  end if;
  if v_task.version <> p_expected_version then
    raise exception 'This task changed since you loaded it.' using errcode = 'UB004';
  end if;
  if not public.task_transition_allowed(v_task.status, p_to_status) then
    raise exception 'A task can''t move from % to %.', v_task.status, p_to_status using errcode = 'UB002';
  end if;

  -- Leaving draft: the task must be fully defined (docs/DATA_MODEL.md §5 invariant 4).
  if v_task.status = 'draft' and p_to_status <> 'cancelled' then
    if v_task.due_at is null then v_missing := array_append(v_missing, 'due date'); end if;
    if coalesce(trim(v_task.definition_of_done), '') = '' then v_missing := array_append(v_missing, 'definition of done'); end if;
    if not exists (select 1 from public.criteria c where c.task_id = v_task.id) then
      v_missing := array_append(v_missing, 'completion criterion');
    end if;
    if v_task.research_required and v_task.research_requirements is null then
      v_missing := array_append(v_missing, 'research requirements');
    end if;
    if cardinality(v_missing) > 0 then
      raise exception 'This task needs a % before it is ready.', array_to_string(v_missing, ', ')
        using errcode = 'UB003', detail = array_to_string(v_missing, ',');
    end if;
  end if;

  -- Starting work: all predecessors must be done.
  if p_to_status = 'in_progress' and exists (
    select 1 from public.task_dependencies d join public.tasks p on p.id = d.predecessor_id
     where d.successor_id = v_task.id and p.status <> 'done'
  ) then
    raise exception 'Finish the tasks this one depends on first.' using errcode = 'UB003', detail = 'dependencies_unmet';
  end if;

  -- Completing: subtasks terminal and required criteria verified or waived.
  if p_to_status = 'done' then
    if exists (select 1 from public.tasks s where s.parent_task_id = v_task.id and s.status not in ('done', 'cancelled')) then
      raise exception 'Finish or cancel the subtasks first.' using errcode = 'UB003', detail = 'subtasks_open';
    end if;
    if exists (
      select 1 from public.criteria c
       where c.task_id = v_task.id and c.required and c.status not in ('verified', 'waived')
    ) then
      raise exception 'Verify this task''s completion criteria first.' using errcode = 'UB003', detail = 'criteria_unverified';
    end if;
  end if;

  perform pg_catalog.set_config('unbound.transition', 'on', true);
  update public.tasks
     set status = p_to_status,
         started_at = case when p_to_status = 'in_progress' then coalesce(started_at, now()) else started_at end,
         completed_at = case when p_to_status = 'done' then now() else null end
   where id = v_task.id
  returning * into v_result;

  perform pg_catalog.set_config('unbound.transition', 'off', true);

  insert into public.audit_logs (user_id, actor, action, subject_type, subject_id, before, after)
  values (v_task.user_id, 'user', 'task.status_changed', 'task', v_task.id,
          jsonb_build_object('status', v_task.status, 'version', v_task.version),
          jsonb_build_object('status', v_result.status, 'version', v_result.version));

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Goal transitions
-- ---------------------------------------------------------------------------
create or replace function public.goal_transition_allowed(p_from text, p_to text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (p_from, p_to) in (
    ('draft', 'planning'), ('draft', 'abandoned'),
    ('planning', 'draft'), ('planning', 'active'), ('planning', 'abandoned'),
    ('active', 'paused'), ('active', 'planning'), ('active', 'achieved'), ('active', 'abandoned'),
    ('paused', 'active'), ('paused', 'abandoned'),
    ('abandoned', 'draft')
  );
$$;

create or replace function public.goal_outcome_met(p_goal_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.criteria c where c.goal_id = p_goal_id and c.required and c.status = 'verified')
     and not exists (
       select 1 from public.criteria c
        where c.goal_id = p_goal_id and c.required and c.status not in ('verified', 'waived')
     );
$$;

create or replace function public.transition_goal(p_goal_id uuid, p_to_status text, p_expected_version integer)
returns public.goals
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_goal public.goals;
  v_result public.goals;
  v_missing text[] := '{}';
begin
  select * into v_goal from public.goals where id = p_goal_id for update;
  if v_goal.id is null then
    raise exception 'Goal not found.' using errcode = 'P0002';
  end if;
  if v_goal.version <> p_expected_version then
    raise exception 'This goal changed since you loaded it.' using errcode = 'UB004';
  end if;
  if not public.goal_transition_allowed(v_goal.status, p_to_status) then
    raise exception 'A goal can''t move from % to %.', v_goal.status, p_to_status using errcode = 'UB002';
  end if;

  if p_to_status = 'active' and v_goal.status = 'planning' then
    if not exists (select 1 from public.milestones m where m.goal_id = v_goal.id and m.status <> 'cancelled') then
      v_missing := array_append(v_missing, 'milestone');
    end if;
    if not exists (select 1 from public.criteria c where c.goal_id = v_goal.id) then
      v_missing := array_append(v_missing, 'outcome criterion');
    end if;
    if not exists (select 1 from public.tasks t where t.goal_id = v_goal.id and t.status = 'ready') then
      v_missing := array_append(v_missing, 'ready task');
    end if;
    if cardinality(v_missing) > 0 then
      raise exception 'This goal needs at least one % before it can start.', array_to_string(v_missing, ', ')
        using errcode = 'UB003', detail = array_to_string(v_missing, ',');
    end if;
  end if;

  if p_to_status = 'achieved' and not public.goal_outcome_met(v_goal.id) then
    raise exception 'Verify the goal''s outcome criteria first.' using errcode = 'UB003', detail = 'criteria_unverified';
  end if;

  perform pg_catalog.set_config('unbound.transition', 'on', true);
  update public.goals
     set status = p_to_status,
         achieved_at = case when p_to_status = 'achieved' then now() else null end
   where id = v_goal.id
  returning * into v_result;

  if p_to_status = 'abandoned' then
    update public.tasks set status = 'cancelled', completed_at = null
     where goal_id = v_goal.id and status not in ('done', 'cancelled');
    update public.milestones set status = 'cancelled'
     where goal_id = v_goal.id and status not in ('done', 'cancelled');
  end if;

  perform pg_catalog.set_config('unbound.transition', 'off', true);

  insert into public.audit_logs (user_id, actor, action, subject_type, subject_id, before, after)
  values (v_goal.user_id, 'user', 'goal.status_changed', 'goal', v_goal.id,
          jsonb_build_object('status', v_goal.status, 'version', v_goal.version),
          jsonb_build_object('status', v_result.status, 'version', v_result.version));

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Milestone transitions
-- ---------------------------------------------------------------------------
create or replace function public.transition_milestone(p_milestone_id uuid, p_to_status text, p_expected_version integer)
returns public.milestones
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ms public.milestones;
  v_result public.milestones;
begin
  select * into v_ms from public.milestones where id = p_milestone_id for update;
  if v_ms.id is null then
    raise exception 'Milestone not found.' using errcode = 'P0002';
  end if;
  if v_ms.version <> p_expected_version then
    raise exception 'This milestone changed since you loaded it.' using errcode = 'UB004';
  end if;
  if (v_ms.status, p_to_status) not in (
    ('pending', 'in_progress'), ('pending', 'done'), ('pending', 'cancelled'),
    ('in_progress', 'pending'), ('in_progress', 'done'), ('in_progress', 'cancelled'),
    ('done', 'in_progress'), ('cancelled', 'pending')
  ) then
    raise exception 'A milestone can''t move from % to %.', v_ms.status, p_to_status using errcode = 'UB002';
  end if;

  if p_to_status = 'done' then
    if exists (select 1 from public.tasks t where t.milestone_id = v_ms.id and t.status not in ('done', 'cancelled')) then
      raise exception 'Finish or cancel this milestone''s tasks first.' using errcode = 'UB003', detail = 'tasks_open';
    end if;
    if exists (
      select 1 from public.criteria c
       where c.milestone_id = v_ms.id and c.required and c.status not in ('verified', 'waived')
    ) then
      raise exception 'Verify this milestone''s criteria first.' using errcode = 'UB003', detail = 'criteria_unverified';
    end if;
  end if;

  perform pg_catalog.set_config('unbound.transition', 'on', true);
  update public.milestones
     set status = p_to_status,
         completed_at = case when p_to_status = 'done' then now() else null end
   where id = v_ms.id
  returning * into v_result;

  perform pg_catalog.set_config('unbound.transition', 'off', true);

  insert into public.audit_logs (user_id, actor, action, subject_type, subject_id, before, after)
  values (v_ms.user_id, 'user', 'milestone.status_changed', 'milestone', v_ms.id,
          jsonb_build_object('status', v_ms.status), jsonb_build_object('status', v_result.status));

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Verification decisions (append-only log + criterion status, one transaction)
-- ---------------------------------------------------------------------------
create or replace function public.decide_verification(
  p_criterion_id uuid,
  p_verdict text,
  p_evidence_ids uuid[],
  p_rationale text,
  p_expected_version integer
)
returns public.criteria
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_c public.criteria;
  v_result public.criteria;
  v_evidence_count integer;
  v_metric_ok boolean;
  v_latest_ai text;
begin
  if p_verdict not in ('verified', 'rejected', 'unverified') then
    raise exception 'Unknown verdict %.', p_verdict using errcode = '22023';
  end if;

  select * into v_c from public.criteria where id = p_criterion_id for update;
  if v_c.id is null then
    raise exception 'Criterion not found.' using errcode = 'P0002';
  end if;
  if v_c.version <> p_expected_version then
    raise exception 'This criterion changed since you loaded it.' using errcode = 'UB004';
  end if;
  if v_c.status = 'waived' then
    raise exception 'A waived criterion can''t be verified.' using errcode = 'UB002';
  end if;

  -- Only evidence attached to this criterion counts.
  select count(*) into v_evidence_count
    from public.completion_evidence e
   where e.criterion_id = v_c.id and e.id = any (coalesce(p_evidence_ids, '{}'));
  if v_evidence_count <> cardinality(coalesce(p_evidence_ids, '{}')) then
    raise exception 'Some evidence does not belong to this criterion.' using errcode = 'UB005';
  end if;

  if p_verdict = 'verified' then
    if v_c.verification_method in ('evidence', 'ai_assisted') and v_evidence_count = 0 then
      raise exception 'Attach evidence before verifying this criterion.' using errcode = 'UB003', detail = 'evidence_required';
    end if;
    if v_c.verification_method = 'metric' then
      select bool_or(case v_c.metric_comparator
                       when 'gte' then e.metric_value >= v_c.metric_target
                       when 'lte' then e.metric_value <= v_c.metric_target
                       when 'eq' then e.metric_value = v_c.metric_target
                     end)
        into v_metric_ok
        from public.completion_evidence e
       where e.criterion_id = v_c.id and e.id = any (p_evidence_ids) and e.evidence_type = 'metric';
      if not coalesce(v_metric_ok, false) then
        raise exception 'The recorded value doesn''t meet the target.' using errcode = 'UB003', detail = 'metric_not_met';
      end if;
    end if;
  end if;

  select verdict into v_latest_ai from public.verifications
   where criterion_id = v_c.id and kind = 'ai_assessment' order by created_at desc limit 1;

  insert into public.verifications (user_id, criterion_id, kind, verdict, rationale, evidence_ids, decided_by, overrides_ai)
  values (v_c.user_id, v_c.id, 'decision', p_verdict, p_rationale, coalesce(p_evidence_ids, '{}'), 'user',
          v_latest_ai is not null and ((v_latest_ai = 'meets') <> (p_verdict = 'verified')));

  perform pg_catalog.set_config('unbound.transition', 'on', true);
  update public.criteria set status = p_verdict where id = v_c.id returning * into v_result;

  perform pg_catalog.set_config('unbound.transition', 'off', true);

  insert into public.audit_logs (user_id, actor, action, subject_type, subject_id, before, after)
  values (v_c.user_id, 'user', 'criterion.decided', 'criterion', v_c.id,
          jsonb_build_object('status', v_c.status), jsonb_build_object('status', v_result.status));

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: authenticated users only
-- ---------------------------------------------------------------------------
revoke all on function public.transition_task(uuid, text, integer) from public, anon;
revoke all on function public.transition_goal(uuid, text, integer) from public, anon;
revoke all on function public.transition_milestone(uuid, text, integer) from public, anon;
revoke all on function public.decide_verification(uuid, text, uuid[], text, integer) from public, anon;
grant execute on function public.transition_task(uuid, text, integer) to authenticated;
grant execute on function public.transition_goal(uuid, text, integer) to authenticated;
grant execute on function public.transition_milestone(uuid, text, integer) to authenticated;
grant execute on function public.decide_verification(uuid, text, uuid[], text, integer) to authenticated;
