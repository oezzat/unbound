-- UNBOUND: intelligent goal capture.
--
-- A goal starts as the user's own words. goal_intakes holds those words, the AI's
-- structured interpretation (validated in the app with Zod), the clarifying Q&A, and,
-- once the user approves, the exact interpretation they approved. goals.original_intent
-- keeps the words on the goal itself, and is never rewritten after capture.

alter table public.goals
  add column original_intent text check (char_length(original_intent) <= 2000);

create table public.goal_intakes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal_id uuid not null,
  conversation_id uuid,
  original_intent text not null check (char_length(trim(original_intent)) between 1 and 2000),
  status text not null default 'interpreting'
    check (status in ('interpreting', 'needs_answers', 'ready', 'failed', 'approved')),
  -- Bumped on every new interpretation; approval names the revision it approves.
  revision integer not null default 0 check (revision >= 0),
  -- Clarification rounds the user has answered.
  rounds integer not null default 0 check (rounds between 0 and 10),
  interpretation jsonb,
  answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array'),
  approved jsonb,
  approved_at timestamptz,
  last_error jsonb,
  provider text,
  model text,
  prompt_version text,
  usage jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (goal_id),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete cascade,
  foreign key (conversation_id, user_id) references public.conversations (id, user_id) on delete set null (conversation_id),
  constraint goal_intakes_approved_shape check ((status = 'approved') = (approved is not null and approved_at is not null))
);
create index goal_intakes_user_idx on public.goal_intakes (user_id, created_at desc);

create trigger goal_intakes_set_updated_at
  before update on public.goal_intakes
  for each row execute function public.set_updated_at();

-- Approval happens only through approve_goal_intake(), and an approved intake is frozen.
create or replace function public.guard_goal_intake()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_approving boolean := coalesce(current_setting('unbound.intake_approval', true), '') = 'on';
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'approved' or new.approved is not null then
      raise exception 'Approve a goal through its review.' using errcode = 'UB002';
    end if;
    return new;
  end if;
  if old.status = 'approved' then
    raise exception 'This goal was already approved.' using errcode = 'UB002';
  end if;
  if (new.status = 'approved' or new.approved is distinct from old.approved or new.approved_at is distinct from old.approved_at)
     and not v_approving then
    raise exception 'Approve a goal through its review.' using errcode = 'UB002';
  end if;
  if new.original_intent is distinct from old.original_intent or new.goal_id is distinct from old.goal_id then
    raise exception 'The original words of a goal are kept as written.' using errcode = 'UB002';
  end if;
  return new;
end;
$$;

create trigger goal_intakes_guard
  before insert or update on public.goal_intakes
  for each row execute function public.guard_goal_intake();

-- ---------------------------------------------------------------------------
-- approve_goal_intake: the user's approved interpretation becomes the goal.
-- p_goal: { title, desiredOutcome, motivation, targetDate, description }
-- p_criteria: [{ description, criterionType, metricTarget, metricUnit, metricComparator }]
-- p_approved: the full approved interpretation, stored for the planner and the audit trail.
-- ---------------------------------------------------------------------------
create or replace function public.approve_goal_intake(
  p_intake_id uuid,
  p_expected_revision integer,
  p_goal jsonb,
  p_criteria jsonb,
  p_approved jsonb
)
returns public.goals
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_intake public.goal_intakes;
  v_goal public.goals;
  v_result public.goals;
  v_crit jsonb;
begin
  select * into v_intake from public.goal_intakes where id = p_intake_id for update;
  if v_intake.id is null then
    raise exception 'Goal review not found.' using errcode = 'P0002';
  end if;
  if v_intake.status = 'approved' then
    raise exception 'This goal was already approved.' using errcode = 'UB002';
  end if;
  if v_intake.status not in ('needs_answers', 'ready') then
    raise exception 'This goal isn''t ready to approve yet.' using errcode = 'UB002';
  end if;
  if v_intake.revision <> p_expected_revision then
    raise exception 'UNBOUND updated this goal since you loaded it.' using errcode = 'UB004';
  end if;
  if jsonb_typeof(p_criteria) <> 'array' or jsonb_array_length(p_criteria) = 0 then
    raise exception 'Add at least one way to tell the goal is achieved.' using errcode = 'UB003', detail = 'criteria';
  end if;

  select * into v_goal from public.goals where id = v_intake.goal_id for update;
  if v_goal.status <> 'draft' then
    raise exception 'This goal has already moved past review.' using errcode = 'UB002';
  end if;
  if (p_goal->>'targetDate') is not null and (p_goal->>'targetDate')::date < current_date - 1 then
    -- one day of slack for time zones ahead of the database clock
    raise exception 'The target date is in the past.' using errcode = 'UB003', detail = 'targetDate';
  end if;

  update public.goals
     set title = p_goal->>'title',
         desired_outcome = nullif(p_goal->>'desiredOutcome', ''),
         motivation = nullif(p_goal->>'motivation', ''),
         description = coalesce(nullif(p_goal->>'description', ''), description),
         target_date = (p_goal->>'targetDate')::date
   where id = v_goal.id;

  delete from public.criteria where goal_id = v_goal.id and status = 'unverified';
  for v_crit in select * from jsonb_array_elements(p_criteria) loop
    insert into public.criteria (user_id, scope, goal_id, description, criterion_type, metric_target, metric_unit,
                                 metric_comparator, verification_method)
    values (
      v_goal.user_id, 'goal', v_goal.id, v_crit->>'description',
      coalesce(v_crit->>'criterionType', 'boolean'),
      (v_crit->>'metricTarget')::numeric,
      nullif(v_crit->>'metricUnit', ''),
      v_crit->>'metricComparator',
      case when v_crit->>'criterionType' = 'metric' then 'metric'
           when v_crit->>'criterionType' = 'artifact' then 'evidence'
           else 'self_attest' end
    );
  end loop;

  perform pg_catalog.set_config('unbound.intake_approval', 'on', true);
  update public.goal_intakes
     set status = 'approved', approved = p_approved, approved_at = now()
   where id = v_intake.id;
  perform pg_catalog.set_config('unbound.intake_approval', 'off', true);

  select * into v_goal from public.goals where id = v_goal.id;
  v_result := public.transition_goal(v_goal.id, 'planning', v_goal.version);

  insert into public.audit_logs (user_id, actor, action, subject_type, subject_id, before, after)
  values (v_goal.user_id, 'user', 'goal.intake_approved', 'goal', v_goal.id,
          jsonb_build_object('original_intent', v_intake.original_intent, 'revision', v_intake.revision),
          jsonb_build_object('goal', p_goal, 'criteria', jsonb_array_length(p_criteria)));

  return v_result;
end;
$$;

-- RLS and privileges (docs/SECURITY.md §3).
alter table public.goal_intakes enable row level security;
alter table public.goal_intakes force row level security;
revoke all on public.goal_intakes from anon;
create policy goal_intakes_select_own on public.goal_intakes
  for select to authenticated using (user_id = (select auth.uid()));
create policy goal_intakes_insert_own on public.goal_intakes
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy goal_intakes_update_own on public.goal_intakes
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke update, delete on public.goal_intakes from authenticated;
grant update (status, revision, rounds, interpretation, answers, approved, approved_at, last_error, provider, model,
              prompt_version, usage)
  on public.goal_intakes to authenticated;

revoke all on function public.approve_goal_intake(uuid, integer, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.approve_goal_intake(uuid, integer, jsonb, jsonb, jsonb) to authenticated;
