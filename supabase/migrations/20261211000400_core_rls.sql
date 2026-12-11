-- UNBOUND M1: row-level security and privileges for the core domain.
-- Pattern (docs/SECURITY.md §3): RLS enabled and forced everywhere; policies compare
-- user_id to auth.uid(); anon gets nothing; append-only tables have no update/delete.

do $$
declare
  t text;
  all_tables text[] := array[
    'availability_exceptions', 'integrations', 'goals', 'conversations', 'messages', 'milestones',
    'tasks', 'task_dependencies', 'task_schedules', 'task_resources', 'task_artifacts', 'criteria',
    'completion_evidence', 'verifications', 'agent_runs', 'agent_actions', 'approval_requests',
    'check_ins', 'notifications', 'outbox_events'
  ];
  -- Full create/read/update/delete on own rows.
  crud_tables text[] := array[
    'availability_exceptions', 'goals', 'conversations', 'milestones', 'tasks', 'task_dependencies',
    'task_schedules', 'task_resources', 'task_artifacts', 'criteria'
  ];
begin
  foreach t in array all_tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;

  foreach t in array crud_tables loop
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_delete_own', t);
  end loop;

  -- Read-only for users (written by background jobs with the service role, or by functions).
  foreach t in array array['integrations', 'agent_runs', 'agent_actions', 'approval_requests', 'check_ins', 'notifications', 'verifications', 'messages', 'completion_evidence'] loop
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select_own', t);
  end loop;
end;
$$;

-- user_id and version are never client-writable on existing rows.
do $$
declare
  t text;
begin
  foreach t in array array['goals', 'milestones', 'tasks', 'criteria'] loop
    execute format('revoke update on public.%I from authenticated', t);
  end loop;
end;
$$;
grant update (title, description, desired_outcome, motivation, target_date, priority, status, achieved_at)
  on public.goals to authenticated;
grant update (title, description, target_date, position, status, completed_at)
  on public.milestones to authenticated;
grant update (goal_id, milestone_id, parent_task_id, title, description, desired_outcome, definition_of_done,
              kind, execution_owner, priority, status, estimated_human_minutes, estimated_ai_minutes, start_at,
              due_at, research_required, research_requirements, agent_instructions, energy, deferral_count,
              started_at, completed_at)
  on public.tasks to authenticated;
grant update (description, criterion_type, metric_target, metric_unit, metric_comparator, verification_method,
              required, status)
  on public.criteria to authenticated;
-- (status columns are additionally guarded by guard_status_change(): only transitions may change them.)

-- messages: users add their own turns; assistant/system turns come from jobs.
create policy messages_insert_own on public.messages
  for insert to authenticated with check (user_id = (select auth.uid()) and role = 'user');
revoke update, delete on public.messages from authenticated;

-- completion_evidence: users submit and withdraw their own evidence; evidence is not edited.
create policy completion_evidence_insert_own on public.completion_evidence
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy completion_evidence_delete_own on public.completion_evidence
  for delete to authenticated using (user_id = (select auth.uid()));
revoke update on public.completion_evidence from authenticated;

-- verifications: append-only; user decisions are written by decide_verification().
create policy verifications_insert_own_decision on public.verifications
  for insert to authenticated
  with check (user_id = (select auth.uid()) and kind = 'decision' and decided_by = 'user');
revoke update, delete, truncate on public.verifications from authenticated;

-- agent_runs: users may only request cancellation.
create policy agent_runs_cancel_own on public.agent_runs
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, update, delete on public.agent_runs from authenticated;
grant update (cancel_requested) on public.agent_runs to authenticated;

-- agent_actions: append-only, written by jobs only.
revoke insert, update, delete, truncate on public.agent_actions from authenticated;

-- approval_requests: created by jobs; decided through a function in M3.
revoke insert, update, delete on public.approval_requests from authenticated;

-- check_ins: users answer them.
create policy check_ins_answer_own on public.check_ins
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, update, delete on public.check_ins from authenticated;
grant update (response, response_note, responded_at) on public.check_ins to authenticated;

-- notifications: users mark them read.
create policy notifications_mark_read_own on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, update, delete on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- integrations: users can see and disconnect; connecting happens server-side.
create policy integrations_delete_own on public.integrations
  for delete to authenticated using (user_id = (select auth.uid()));
revoke insert, update on public.integrations from authenticated;

-- outbox_events: no access for users at all.
revoke all on public.outbox_events from authenticated;

-- task_readiness view runs with the caller's privileges (security_invoker).
revoke all on public.task_readiness from anon;
grant select on public.task_readiness to authenticated;
