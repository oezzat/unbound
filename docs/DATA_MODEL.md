# UNBOUND — Data Model

Status: v0.3 (M1 implemented) · Last updated: 2026-12-11

Related: [PRD.md](PRD.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [SECURITY.md](SECURITY.md)

---

## 1. Conventions

- PostgreSQL (Supabase). Schema `public` for app tables; `auth` is Supabase-managed.
- Primary keys: `id uuid default gen_random_uuid()`.
- Every user-owned table has `user_id uuid not null references auth.users(id) on delete cascade`, an index on it, and RLS (SECURITY.md §3). Child rows carry `user_id` too (denormalized) so every RLS policy is a single equality check with no joins. Composite foreign keys `(parent_id, user_id) → parent(id, user_id)` guarantee a child can never point at another user's parent.
- Timestamps: `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` maintained by trigger.
- Mutable aggregate roots (`goals`, `milestones`, `tasks`, `criteria`, `approval_requests`) carry `version int not null default 1`, incremented by trigger on every update, for optimistic concurrency and approval staleness checks.
- Enumerations are `text` with `CHECK` constraints (easier to migrate than `enum` types). Allowed values below are the source of truth, mirrored in `src/lib/schemas`.
- Append-only tables (`audit_logs`, `verifications`, `agent_actions`, `accountability_events`) have no UPDATE/DELETE policy for the `authenticated` role.
- Cancellation is a status, not a soft delete. Account deletion cascades.

## 2. Entity relationship overview

```
auth.users 1─1 profiles 1─1 user_preferences
     ├─< availability_windows  ├─< availability_exceptions  ├─< integrations
     │
     ├─< goals
     │     ├─< criteria (scope=goal)
     │     ├─< conversations (kind=goal_intake | coaching) ─< messages
     │     └─< milestones ─< criteria (scope=milestone)
     │            └─< tasks (goal_id/milestone_id nullable; parent_task_id = subtasks)
     │                  ├─< criteria (scope=task)
     │                  ├─< task_dependencies (predecessor → successor)
     │                  ├─< task_schedules
     │                  ├─< task_resources
     │                  ├─< task_artifacts
     │                  └─< agent_runs ─< agent_actions
     │
     ├─< criteria ─< completion_evidence ;  criteria ─< verifications
     ├─< approval_requests
     ├─< commitments ├─< accountability_events ─< check_ins ├─< weekly_reviews
     ├─< notifications ─< notification_deliveries
     ├─< schedule_runs
     ├─< audit_logs
     └─< outbox_events (service role only)
```

## 3. Tables

### 3.1 Profile and preferences

**profiles**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | = `auth.users.id` |
| user_id | uuid | = id (uniform RLS) |
| display_name | text | |
| timezone | text not null default 'UTC' | IANA name, validated against `pg_timezone_names` |
| onboarding_completed_at | timestamptz null | gate for `(app)` routes |
| deletion_requested_at | timestamptz null | grace period start |

Created by trigger on `auth.users` insert (with its `user_preferences` row).

**user_preferences**
| Column | Type | Notes |
|---|---|---|
| user_id | uuid PK | |
| autonomy_level | text | `ask_always` \| `consequential_only` (default) |
| communication_style | text | `concise` (default) \| `detailed` \| `encouraging` \| `direct` |
| working_hours_start, working_hours_end | time | default 09:00 / 17:00 local |
| weekly_available_minutes | int null | declared capacity; scheduler caps load at this |
| max_daily_load_pct | int | default 80, 10–100 |
| primary_objectives | text[] | free-text objectives captured in onboarding; each may seed a draft goal |
| week_starts_on | smallint | 0–6, default 1 |
| weekly_review_dow, weekly_review_time | smallint, time | default Sunday 18:00 |
| email_notifications | bool | default true |
| quiet_hours_start, quiet_hours_end | time | default 22:00 / 08:00 local |
| daily_plan_enabled, daily_plan_time | bool, time | default true, 08:00 |
| notification_overrides | jsonb | `{ "<type>": {"email": bool} }` |
| email_bounced_at | timestamptz null | |

**availability_windows**: id, user_id, day_of_week (0–6), start_time, end_time (local; CHECK end > start), kind (`focus` \| `light`).

**availability_exceptions**: id, user_id, starts_at, ends_at (timestamptz), kind (`unavailable` \| `extra`), suppress_accountability (bool, default true for `unavailable`).

**integrations** (table exists in MVP; no integration is offered until it actually works)
| Column | Type | Notes |
|---|---|---|
| id, user_id | | |
| provider | text | `google_calendar` \| `gmail` \| ... |
| status | text | `connected` \| `revoked` \| `error` |
| scopes | text[] | granted scopes |
| external_account_id | text | |
| vault_secret_id | uuid | reference to token in Supabase Vault; tokens never stored in plain columns |
| last_synced_at | timestamptz null | |
| | | UNIQUE (user_id, provider, external_account_id) |

### 3.2 Goals

**goals**
| Column | Type | Notes |
|---|---|---|
| id, user_id, version | | |
| title | text not null | 1–200 chars |
| description | text | |
| desired_outcome | text | the end state in the user's words |
| motivation | text | the "why" |
| target_date | date | |
| priority | smallint | 1–5, default 3 |
| status | text | `draft` \| `planning` \| `active` \| `paused` \| `achieved` \| `abandoned` |
| achieved_at | timestamptz null | |
| source | text | `onboarding` \| `manual` |
| original_intent | text null | the user's own words at capture, verbatim; not client-updatable |

Index: `(user_id, status)`.

**goal_intakes** (goal capture; one per goal)
| Column | Type | Notes |
|---|---|---|
| id, user_id | | |
| goal_id | uuid unique | the draft goal created at capture |
| conversation_id | uuid null | the `goal_intake` conversation |
| original_intent | text not null | verbatim; immutable (trigger) |
| status | text | `interpreting` \| `needs_answers` \| `ready` \| `failed` \| `approved` |
| revision | integer | bumped per interpretation; approval names the revision reviewed |
| rounds | integer | clarification rounds answered |
| interpretation | jsonb null | Zod-validated `Interpretation` (src/server/intake/schema.ts) |
| answers | jsonb | `[{questionId, field, question, answer \| null (skipped), assumptionIfSkipped, round}]` |
| approved, approved_at | jsonb, timestamptz | the interpretation as approved, with edited fields and accepted assumptions; set only by `approve_goal_intake()`; frozen after |
| last_error | jsonb null | `{code, message}` when interpretation failed |
| provider, model, prompt_version, usage | | last run's model and cumulative tokens |

`approve_goal_intake(intake, expected_revision, goal, criteria, approved)` writes the reviewed fields to the goal, replaces its unverified outcome criteria, freezes the intake, moves the goal `draft → planning`, and writes `goal.intake_approved` to the audit log, in one transaction.

### 3.3 Conversations

**conversations**: id, user_id, goal_id (null), task_id (null), kind (`goal_intake` \| `coaching` \| `task`), title, created_at, updated_at.

**messages**
| Column | Type | Notes |
|---|---|---|
| id, user_id, conversation_id | | |
| role | text | `user` \| `assistant` \| `system` |
| content | text | |
| metadata | jsonb | e.g. `{ "clarifying_question": true, "answered": true }` |
| agent_run_id | uuid null | assistant messages produced by a run |
| created_at | | |

The user's first words are a user message in a `goal_intake` conversation. Clarifying questions and answers live on `goal_intakes` (structured, so the planner can read them); the conversation can mirror them later.

### 3.4 Milestones

**milestones**: id, user_id, goal_id, version, title, description, target_date (≤ goal target_date, checked in service), position, status (`pending` \| `in_progress` \| `done` \| `cancelled`), risk (`on_track` \| `at_risk` \| `late`), completed_at.

### 3.5 Tasks

**tasks**
| Column | Type | Notes |
|---|---|---|
| id, user_id, version | | |
| goal_id | uuid null | null = inbox task |
| milestone_id | uuid null | must belong to the same goal (composite FK + trigger) |
| parent_task_id | uuid null | parent task; one level deep (trigger) |
| title | text not null | 1–300 chars |
| description | text | |
| desired_outcome | text | what this task should produce or change |
| definition_of_done | text null | required to leave `draft` |
| kind | text | `action` (default) \| `research` \| `draft` \| `review` |
| execution_owner | text | `human` \| `ai` \| `collaborative` |
| priority | smallint | 1–5, default 3 |
| status | text | `draft` \| `ready` \| `scheduled` \| `in_progress` \| `awaiting_review` \| `done` \| `cancelled` |
| estimated_human_minutes | int null | ≥ 0; human effort (for `ai` tasks: review time) |
| estimated_ai_minutes | int null | ≥ 0; expected agent wall time |
| start_at | timestamptz null | earliest start (scheduler respects it) |
| due_at | timestamptz null | required to leave `draft`; CHECK `due_at >= start_at` |
| research_required | bool | default false |
| research_requirements | jsonb null | `{ question, output_spec, depth: 'quick'|'standard'|'deep' }`; required when `research_required` |
| agent_instructions | jsonb null | other instructions for `ai`/`collaborative` work |
| energy | text | `low` \| `medium` \| `high` |
| pending_approval_id | uuid null | set while a consequential approval targeting the task is pending; blocks conflicting edits |
| deferral_count | int | default 0 |
| started_at, completed_at | timestamptz null | |
| created_by | text | `user` \| `agent:planner` \| `agent:replanner` |

Indexes: `(user_id, status)`, `(user_id, due_at)`, `(goal_id)`, `(milestone_id)`, `(parent_task_id)`.

Execution owner semantics:
- `human`: the user does the work; scheduler places `estimated_human_minutes`.
- `ai`: an agent does the work; result lands in `awaiting_review`; scheduler places a review block.
- `collaborative`: an agent prepares (research/draft) first, then the user does the rest; the task stays `in_progress` across both phases and the scheduler places the human portion after the agent run finishes.

`blocked` is derived (view `task_readiness`), never stored.

**task_dependencies**: id, user_id, predecessor_id, successor_id, created_at. CHECK `predecessor_id <> successor_id`; UNIQUE (predecessor_id, successor_id); composite FKs to tasks with user_id. A trigger on insert/update takes a per-user advisory lock, runs a recursive-CTE reachability check from `successor_id` to `predecessor_id`, and raises SQLSTATE `UB001` if the edge would close a cycle.

**view task_readiness**: per task, `unmet_predecessor_count`, `is_actionable` (status in (`ready`,`scheduled`) and count = 0), `is_blocked`.

**task_schedules** — time blocks for a task
| Column | Type | Notes |
|---|---|---|
| id, user_id, task_id | | |
| starts_at, ends_at | timestamptz | CHECK ends_at > starts_at |
| block_type | text | `work` \| `review` |
| pinned | bool | user-fixed |
| schedule_run_id | uuid null | |
| status | text | `planned` \| `started` \| `missed` \| `done` |

**schedule_runs**: id, user_id, ran_at, input_hash, task_count, infeasible jsonb (`[{task_id, shortfall_minutes}]`), duration_ms.

**task_resources** — inputs to a task: links, files, notes, contacts, research sources
| Column | Type | Notes |
|---|---|---|
| id, user_id, task_id | | |
| resource_type | text | `link` \| `file` \| `note` \| `contact` \| `source` |
| title | text | |
| url | text null | |
| storage_path | text null | bucket `resources`, prefix `{user_id}/` |
| content | text null | note text or source excerpt |
| added_by | text | `user` \| `agent:<name>` |
| agent_run_id | uuid null | for research sources |
| fetched_at | timestamptz null | sources |
| excluded | bool | default false; `exclusion_reason` text |

**task_artifacts** — outputs produced for a task
| Column | Type | Notes |
|---|---|---|
| id, user_id, task_id | | |
| agent_run_id | uuid null | null = user-created |
| artifact_type | text | `research_report` \| `document` \| `checklist` \| `plan_proposal` |
| title | text | |
| content_md | text | |
| data | jsonb | typed payload, e.g. research `{findings:[{claim, resource_ids[]}], recommendations, open_questions, disagreements, completeness}` |
| status | text | `draft` \| `accepted` \| `rejected` |

### 3.6 Criteria, evidence and verification

**criteria** — goal outcome criteria and milestone/task completion criteria
| Column | Type | Notes |
|---|---|---|
| id, user_id, version | | |
| scope | text | `goal` \| `milestone` \| `task` |
| goal_id / milestone_id / task_id | uuid null | exactly one non-null, matching `scope` (CHECK) |
| description | text not null | |
| criterion_type | text | `boolean` \| `metric` \| `artifact` |
| metric_target, metric_unit, metric_comparator | numeric, text, text | required if `metric`; comparator `gte` \| `lte` \| `eq` |
| verification_method | text | `self_attest` \| `evidence` \| `metric` \| `ai_assisted` |
| required | bool | default true |
| status | text | `unverified` \| `pending_verification` \| `verified` \| `rejected` \| `waived` |

"Outcome criteria" in the PRD = `criteria` with scope `goal`; "completion criteria" = scope `milestone` or `task`.

**completion_evidence**
| Column | Type | Notes |
|---|---|---|
| id, user_id | | |
| criterion_id | uuid | |
| task_id | uuid null | context |
| evidence_type | text | `file` \| `link` \| `note` \| `metric` \| `artifact` |
| storage_path | text null | bucket `evidence`, prefix `{user_id}/` |
| url, url_title | text null | |
| note | text null | |
| metric_value | numeric null | unit = criterion's unit |
| task_artifact_id | uuid null | |
| submitted_at | timestamptz | |

**verifications** — append-only decision log: id, user_id, criterion_id, kind (`ai_assessment` \| `decision`), verdict (assessment: `meets` \| `does_not_meet` \| `insufficient`; decision: `verified` \| `rejected` \| `unverified`), rationale, evidence_ids uuid[], decided_by (`user` \| `agent:verifier` \| `system`), agent_run_id, overrides_ai bool, created_at. `criteria.status` is updated in the same transaction as each `decision` row.

### 3.7 Agents

**agent_runs**
| Column | Type | Notes |
|---|---|---|
| id, user_id | | |
| agent | text | `planner` \| `researcher` \| `drafter` \| `replanner` \| `verifier` |
| task_id / goal_id / criterion_id | uuid null | subject |
| trigger | text | event name |
| idempotency_key | text UNIQUE | |
| status | text | `queued` \| `running` \| `succeeded` \| `partial` \| `failed` \| `cancelled` |
| cancel_requested | bool | |
| budget | jsonb | `{max_steps, max_tokens, max_cost_usd, max_seconds}` |
| usage | jsonb | `{tokens_in, tokens_out, cost_usd, steps}` |
| result | jsonb null | typed per agent |
| error | jsonb null | `{code, message}` (user-safe) |
| provider, model, prompt_version | text | |
| started_at, finished_at | timestamptz | |

**agent_actions** — append-only, one row per LLM call or tool call
| Column | Type | Notes |
|---|---|---|
| id, user_id, agent_run_id | | |
| seq | int | UNIQUE (agent_run_id, seq) |
| action_type | text | `llm_call` \| `tool_call` \| `validation` \| `repair` |
| tool_name | text null | |
| permission_class | text null | `read` \| `internal_write` \| `consequential` |
| input | jsonb | redacted per SECURITY.md |
| output_summary | jsonb | |
| status | text | `ok` \| `error` |
| tokens_in, tokens_out | int | |
| cost_usd | numeric(10,6) | per-user daily cost cap is summed from here |
| latency_ms | int | |
| created_at | | |

### 3.8 Approvals

**approval_requests**
| Column | Type | Notes |
|---|---|---|
| id, user_id, version | | |
| action_type | text | `apply_plan` \| `apply_replan` \| `change_target_date` \| `bulk_cancel` \| `waive_criterion` \| `accept_ai_verification` \| `assign_to_ai` \| `create_subtasks` |
| target_type, target_id | text, uuid | |
| target_version | int | compared on apply |
| payload | jsonb | proposal (schema per action_type) |
| edited_payload | jsonb null | for `approved_with_edits` |
| diff | jsonb | human-readable change list |
| rationale | text | |
| risk_level | text | `low` \| `medium` \| `high` |
| requested_by | text | `agent:<name>` \| `system` |
| agent_run_id | uuid null | |
| status | text | `pending` \| `approved` \| `approved_with_edits` \| `rejected` \| `expired` \| `stale` |
| expires_at | timestamptz | default now() + 7 days |
| decided_at | timestamptz null | |

Applied only through `apply_approved(approval_id)`.

### 3.9 Accountability

**commitments**: id, user_id, week_start (date), task_id, outcome (`pending` \| `kept` \| `missed` \| `released`); UNIQUE (user_id, week_start, task_id).

**accountability_events** — append-only: id, user_id, kind (`missed_due` \| `missed_block` \| `repeated_deferral` \| `milestone_at_risk` \| `goal_stalled`), subject_type, subject_id, period_key, details jsonb; UNIQUE (user_id, kind, subject_id, period_key).

**check_ins**: id, user_id, goal_id (null), task_id (null), accountability_event_id (null), check_in_type (`scheduled` \| `missed_work` \| `weekly_review`), prompt, options jsonb, response (`reschedule` \| `shrink` \| `split` \| `hand_to_ai` \| `drop` \| `replan` \| null), response_note, responded_at, created_at.

**weekly_reviews**: id, user_id, week_start, metrics jsonb (computed), narrative_md (AI, optional); UNIQUE (user_id, week_start).

### 3.10 Notifications

**notifications**: id, user_id, type, title, body, link_path, subject_type, subject_id, dedup_key (UNIQUE per user), urgency (`normal` \| `high`), read_at, created_at.

**notification_deliveries**: id, user_id, notification_id, channel (`in_app` \| `email`), status (`pending` \| `deferred` \| `sent` \| `failed`), scheduled_for, provider_message_id, attempts, last_error.

### 3.11 System

**audit_logs** — append-only: id, user_id, actor (`user` \| `agent:<name>` \| `system:<job>`), action (e.g. `task.status_changed`, `approval.decided`, `agent.tool_called`), subject_type, subject_id, before jsonb, after jsonb, agent_run_id, approval_request_id, request_id, created_at.

**outbox_events** (service role only): id, user_id, event_name, payload jsonb, created_at, dispatched_at, attempts.

## 4. Transactional state transitions

State changes on `goals`, `milestones`, `tasks` and `criteria` go through SQL functions (migration `..._state_transitions.sql`). Each runs in one transaction: it locks the row, compares `version` with the caller's expected version (optimistic concurrency), validates the transition against the allowed-transition table, checks guards, applies side effects and writes `audit_logs`. They are `SECURITY INVOKER`, so RLS still applies to every row they touch.

| Function | Purpose |
|---|---|
| `transition_task(task_id, to_status, expected_version)` | Task state machine and guards (§5) |
| `transition_goal(goal_id, to_status, expected_version)` | Goal guards; `abandoned` cancels open tasks and milestones |
| `transition_milestone(milestone_id, to_status, expected_version)` | Milestone completion guards |
| `decide_verification(criterion_id, verdict, evidence_ids, rationale, expected_version)` | Appends a decision to `verifications`, updates the criterion, enforces evidence and metric rules |
| `apply_approved(approval_id, edited_payload)` | Applies an approved proposal atomically (added in M3 with the planner) |

Status columns cannot be changed any other way: a `guard_status_change` trigger rejects direct status updates, and inserts with a non-initial status, unless the write comes from one of these functions.

Cycle prevention is a `BEFORE INSERT/UPDATE` trigger on `task_dependencies` that takes a per-user advisory lock, then walks successors with a recursive CTE. Two concurrent inserts that would each close half of a cycle are serialized, so one fails.

Plain field edits use `update … where id = $1 and version = $2` from the repository layer (`src/server/repo/util.ts`); zero rows updated means `version_conflict` (or not found). A `bump_version` trigger increments `version` on every update.

Errors raised by the schema use custom SQLSTATEs with user-safe messages, mapped in `src/server/errors.ts`: `UB001` cycle, `UB002` invalid transition, `UB003` guard failed, `UB004` version conflict, `UB005` invalid reference.

### Implemented in M1 vs later

Implemented in M1: every table in §3.1–3.8 plus `check_ins`, `notifications`, `audit_logs` and `outbox_events`. Added with the milestone that first uses them: `schedule_runs` (M4), `commitments`, `accountability_events`, `weekly_reviews`, `notification_deliveries` (M6).

## 5. Key invariants (tested)

1. Every child row's `user_id` equals its parent's (composite FKs).
2. The dependency graph per user is acyclic.
3. Subtasks are one level deep; a parent is `done` only when all subtasks are terminal.
4. A task leaves `draft` only with execution_owner, due_at, definition_of_done and ≥1 criterion; and with `research_requirements` if `research_required`.
5. A goal is `active` only with ≥1 milestone, ≥1 goal-scope criterion and ≥1 `ready` task.
6. A goal is `achieved` iff all required, non-waived goal-scope criteria are `verified`.
7. `criteria.status` equals the verdict of its latest `decision` verification (or `unverified`).
8. Append-only tables are never updated or deleted by `authenticated`.
9. A dependent task cannot move to `in_progress` while any predecessor is not `done`.

## 6. Storage

| Bucket | Visibility | Path | Policy |
|---|---|---|---|
| `evidence` | private | `{user_id}/{criterion_id}/{uuid}-{filename}` | first path segment = `auth.uid()`; 25 MB; MIME allowlist |
| `resources` | private | `{user_id}/{task_id}/{uuid}-{filename}` | same |
| `exports` | private | `{user_id}/{export_id}.zip` | owner read; signed URLs, 24 h |

## 7. Migrations

- `supabase/migrations/<timestamp>_<name>.sql`, applied by the Supabase CLI; never manual changes.
- Files: `..._foundation.sql` (helpers, profiles, preferences, availability, audit log, onboarding), `..._core_domain.sql` (all domain tables and structural triggers), `..._state_transitions.sql` (status guard and transition functions), `..._core_rls.sql` (RLS policies and column privileges). Storage buckets and policies arrive with file uploads (M2).
- TypeScript types generated with `supabase gen types typescript --local > src/lib/database.types.ts`.
- Forward-only; RLS and repository tests run on every migration in CI.
