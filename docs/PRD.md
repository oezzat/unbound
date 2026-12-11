# UNBOUND — MVP Product Requirements Document

Status: Draft v0.1 · Owner: Omar · Last updated: 2026-12-11

Related: [ARCHITECTURE.md](ARCHITECTURE.md) · [DATA_MODEL.md](DATA_MODEL.md) · [AGENT_DESIGN.md](AGENT_DESIGN.md) · [SECURITY.md](SECURITY.md) · [ROADMAP.md](ROADMAP.md)

---

## 1. Product summary

UNBOUND is an AI-powered personal execution system. A user states a goal; UNBOUND turns it into a measurable outcome, milestones and tasks that each have an owner, a deadline and a definition of done; schedules them against the user's real availability; researches and prepares work on the user's behalf; surfaces the single next best action; and verifies accomplishment against evidence rather than activity.

### 1.1 MVP promise

> "Tell UNBOUND what you want to achieve. It builds a plan you approve, does the research and preparation for you, tells you what to do next, keeps you accountable, and confirms when you've actually achieved it."

### 1.2 Target user (MVP)

A single individual pursuing 1–5 meaningful personal or professional goals over weeks to months (for example: launch a side business, run a half marathon, change careers, prepare for an exam). MVP is single-user per account; shared goals and teams are post-MVP.

### 1.3 Core principles → product rules

| Principle | Product rule that enforces it |
|---|---|
| Every goal translates into achievable actions | A goal cannot become `active` until it has ≥1 milestone and ≥1 `ready` task. |
| Every task has a clear definition of done | `definition_of_done` is required before a task can leave `draft`. |
| Every task has owner, deadline, completion criteria | `execution_owner`, `due_at`, `definition_of_done` and ≥1 completion criterion are required to leave `draft`. |
| AI proactively reduces human work | Tasks the agent can do (research, drafting, preparation) default to execution owner `ai` or `collaborative`, with human review. |
| Continuously identify the next best action | A deterministic ranker recomputes the Next Best Action (NBA) on every relevant state change. |
| Plans adapt | Missed deadlines, blocked tasks and new information trigger a re-plan proposal. |
| Outcomes over activity | Goals are complete only when their outcome criteria are verified; progress = verified criteria, not ticked tasks. |
| User retains control | Every consequential action (plan changes, external actions, verification overrides) requires explicit approval. |

### 1.4 Non-goals for MVP

- Team or shared workspaces, delegation to other humans.
- Agent actions that change the outside world (sending email, booking, purchasing, posting). The approval system is built and exercised on internal consequential actions; external action tools are post-MVP. Nothing is mocked and presented as operational.
- Native mobile apps (responsive web only).
- Calendar write-back (MVP reads availability windows the user enters; Google Calendar read sync is a stretch goal).
- Billing.

### 1.5 Terminology

| Term | Meaning |
|---|---|
| Goal | What the user wants to achieve, with a target date. |
| Outcome criterion | A measurable condition that, when verified, means the goal is achieved. |
| Milestone | An intermediate checkpoint with its own completion criteria and target date. |
| Task | A unit of work with owner, deadline, definition of done, completion criteria. May have subtasks (one level). |
| Execution owner | `human` (the user does it), `ai` (UNBOUND's agent does it, the user reviews), or `collaborative` (the agent prepares, the user finishes). |
| Dependency | Task B cannot start until task A is `done` (finish-to-start). |
| Agent run | One durable execution of an AI agent against a task or planning request. |
| Approval | A recorded human decision on a proposed consequential action. |
| Evidence | An artifact (file, link, note, metric value, agent output) submitted against a criterion. |
| Verification | The decision that a criterion is met, with method, evidence and decider. |
| NBA | Next Best Action: the single highest-ranked actionable task for the user right now. |

---

## 2. Responsibility split: deterministic vs probabilistic

This split is normative and is mirrored in ARCHITECTURE.md §3 and AGENT_DESIGN.md §2.

| Concern | Deterministic system (code, SQL, state machines) | Probabilistic AI (LLM) |
|---|---|---|
| Goal/task lifecycle | All state transitions, guards, invariants | — |
| Plan generation | Validates, persists, diffs proposals | Proposes outcome criteria, milestones, tasks, estimates, DoD |
| Dependencies | Cycle detection, readiness, critical path | Suggests dependencies in proposals |
| Scheduling | Slot allocation, feasibility, conflict detection | — (may explain a schedule in words) |
| Next best action | Ranking formula | Optional one-line rationale text |
| Research | Job orchestration, budgets, citation storage | Query planning, reading, synthesis |
| Agent execution | Tool permissioning, budgets, retries, idempotency, audit | Choosing tools and producing content within the allowed set |
| Approvals | Classifying what needs approval, enforcing gates, expiry | — |
| Accountability | Detecting misses, streaks, check-in cadence | Drafting check-in prompts and re-plan proposals |
| Verification | Which methods apply, who may decide, final state | Advisory assessment of evidence vs criteria |
| Notifications | Triggers, throttling, quiet hours, delivery | Optional wording of digests |
| Permissions & tenancy | RLS, auth, secrets | — |

Rule: **AI output never mutates state directly.** It is parsed with a Zod schema into a *proposal*, and deterministic code decides whether to apply it, apply it after approval, or reject it.

---

## 3. Core domains

Each domain lists user stories (US), functional requirements (FR), acceptance criteria (AC), data requirements, and failure scenarios (FS). Entity names refer to [DATA_MODEL.md](DATA_MODEL.md).

### 3.1 User profile and preferences

**User stories**
- US-PRF-1: As a new user, I sign up with email and password, a magic link, or Google, and I can recover my account if I forget my password.
- US-PRF-2: As a user, I set my time zone, working hours and weekly availability so that schedules fit my life.
- US-PRF-3: As a user, I choose how much autonomy the agent has (ask before everything / ask before consequential actions) so that I stay in control.
- US-PRF-4: As a user, I set notification channels and quiet hours.
- US-PRF-5: As a user, I can export or delete all my data.

**Functional requirements**
- FR-PRF-1: Authentication via Supabase Auth: email + password with email confirmation, magic link, Google OAuth (when configured); logout; password recovery by email.
- FR-PRF-2: A `profiles` row is created on first sign-in with defaults (time zone from browser, 09:00–17:00 Mon–Fri availability, autonomy = `consequential_only`, quiet hours 22:00–08:00).
- FR-PRF-3: Availability is stored as weekly recurring windows plus date-specific exceptions (`availability_windows`, `availability_exceptions`).
- FR-PRF-4: Autonomy level options: `ask_always`, `consequential_only`. (`autonomous` is reserved, not offered in MVP.)
- FR-PRF-5: Data export produces a JSON archive of all user-owned rows and storage objects; deletion hard-deletes after a 7-day grace period.
- FR-PRF-6: Onboarding collects time zone, working hours, weekly available time, preferred communication style and primary objectives in ≤4 short steps; each primary objective can become a draft goal.

**Acceptance criteria**
- AC-PRF-1: A new user reaches goal creation in under 2 minutes with defaults applied.
- AC-PRF-2: Changing time zone re-renders all dates and triggers a re-schedule job.
- AC-PRF-3: A user cannot read or write another user's profile (verified by RLS test).
- AC-PRF-4: Export contains every table listed as user-owned in DATA_MODEL.md.

**Data**: `profiles`, `user_preferences`, `availability_windows`, `availability_exceptions`, `integrations` (post-MVP use).

**Failure scenarios**
- FS-PRF-1: Browser time zone undetectable → default UTC, show a banner asking to confirm.
- FS-PRF-2: Availability has zero hours → scheduler marks everything unschedulable and NBA shows "Add availability".
- FS-PRF-3: OAuth provider outage → magic link remains available.
- FS-PRF-4: Deletion requested while agent runs are active → runs are cancelled before deletion proceeds.

### 3.2 Goals and desired outcomes

**User stories**
- US-GOL-1: As a user, I describe a goal in plain language ("Run a half marathon by June 1") and UNBOUND helps me sharpen it.
- US-GOL-2: As a user, I answer a few clarifying questions so that the plan fits my situation.
- US-GOL-3: As a user, I see measurable outcome criteria for my goal and can edit them.
- US-GOL-4: As a user, I see progress as the share of outcome criteria verified, plus milestone status.
- US-GOL-5: As a user, I can pause, resume or abandon a goal.

**Functional requirements**
- FR-GOL-1: Goal fields: title, description, motivation (why), target date, status, priority (1–5).
- FR-GOL-2: Goal lifecycle (deterministic): `draft → planning → active ⇄ paused → achieved | abandoned`. Guards: `planning → active` requires an approved plan with ≥1 milestone, ≥1 outcome criterion and ≥1 task in `ready`; `active → achieved` requires all *required* outcome criteria `verified`.
- FR-GOL-3: AI clarification: up to 5 clarifying questions generated per goal in a `goal_intake` conversation; the user may skip any.
- FR-GOL-4: Outcome criteria have a type: `metric` (target value + unit + comparator), `boolean` (yes/no condition), or `artifact` (a deliverable exists). Each has a verification method (see 3.11).
- FR-GOL-5: Goal progress = verified required criteria ÷ required criteria. Task completion % is shown separately as "activity" and never labelled as progress.
- FR-GOL-6: Max 10 active goals per user in MVP (soft limit, configurable).

**Acceptance criteria**
- AC-GOL-1: A goal cannot be activated without meeting the guard in FR-GOL-2 (unit test on the state machine).
- AC-GOL-2: A goal with 3 required criteria, 2 verified, shows 67% progress regardless of task completion.
- AC-GOL-3: Abandoning a goal cancels its non-terminal tasks and pending agent runs, and records an audit event.

**Data**: `goals`, `criteria` (scope `goal`), `conversations`, `messages`.

**Failure scenarios**
- FS-GOL-1: Vague goal ("be happier") → AI proposes measurable proxies; user must accept or write one before activation.
- FS-GOL-2: Target date in the past or infeasible → scheduler flags infeasibility; user chooses new date or scope.
- FS-GOL-3: AI clarification fails (provider error) → user can proceed to manual planning; retry is offered.
- FS-GOL-4: Goal touches regulated advice (medical, legal, financial) → plan includes a "consult a professional" task and the AI avoids prescriptive advice.

### 3.3 Milestones

**User stories**
- US-MIL-1: As a user, I see my goal broken into 3–7 milestones with target dates.
- US-MIL-2: As a user, I reorder, rename, add or remove milestones.
- US-MIL-3: As a user, I see which milestone is at risk.

**Functional requirements**
- FR-MIL-1: Milestone fields: title, description, target date, sequence, status, completion criteria (reusing `criteria` with `milestone_id`).
- FR-MIL-2: Lifecycle: `pending → in_progress → done` (+ `cancelled`). `done` requires all its required criteria verified **and** all its tasks terminal (`done` or `cancelled`).
- FR-MIL-3: Milestone target dates must be ≤ goal target date (validation).
- FR-MIL-4: Risk status (deterministic): `on_track | at_risk | late`, from scheduled finish of its last task vs target date.

**Acceptance criteria**
- AC-MIL-1: Completing the last task does not complete the milestone if a required criterion is unverified.
- AC-MIL-2: A milestone whose scheduled finish exceeds its target date shows `at_risk` within one scheduling cycle.

**Data**: `milestones`, `criteria`.

**Failure scenarios**
- FS-MIL-1: User deletes a milestone with tasks → tasks must be moved or cancelled (explicit choice).
- FS-MIL-2: All milestones cancelled on an active goal → goal returns to `planning`.

### 3.4 Tasks and subtasks

**User stories**
- US-TSK-1: As a user, every task tells me exactly what "done" looks like.
- US-TSK-2: As a user, I see which tasks UNBOUND will do, which I must do, and which we do together.
- US-TSK-3: As a user, I break a task into subtasks (or ask AI to).
- US-TSK-4: As a user, I quick-add a task with natural language ("call the gym tomorrow 30m").
- US-TSK-5: As a user, I mark a task done and attach evidence.

**Functional requirements**
- FR-TSK-1: Task fields: title, description, desired_outcome, goal_id, milestone_id (nullable for inbox tasks), parent_task_id (one level of subtasks), execution_owner (`human|ai|collaborative`), definition_of_done, priority (1–5), status, estimated_human_minutes, estimated_ai_minutes, start_at, due_at, dependencies, research_required + research_requirements, completion evidence (via criteria), energy (`low|medium|high`).
- FR-TSK-2: Lifecycle (deterministic, see ARCHITECTURE.md §5): `draft → ready → scheduled → in_progress → awaiting_review → done`, plus `cancelled`. `blocked` is derived from unmet dependencies, not stored. A pending approval locks the task via `pending_approval_id` rather than changing its status. Guard to leave `draft`: execution owner, due_at, definition_of_done, ≥1 completion criterion, and research requirements when research is required.
- FR-TSK-3: `ai` tasks execute via agent runs and land in `awaiting_review`; a human accepts the output (→ verification) or requests changes (→ `ready` with feedback).
- FR-TSK-4: A parent task cannot be `done` until all subtasks are terminal.
- FR-TSK-5: Natural-language quick-add is parsed by AI into a draft task; deterministic code validates dates relative to the user's time zone.
- FR-TSK-6: Inbox: tasks without a goal are allowed but are excluded from goal progress.

**Acceptance criteria**
- AC-TSK-1: A task with no DoD cannot be moved to `ready` (API returns 422 with the missing fields).
- AC-TSK-2: An agent task cannot transition to `done` without a human review decision recorded.
- AC-TSK-3: Quick-add "tomorrow" for a user in UTC−8 at 23:30 local resolves to the next local day.

**Data**: `tasks`, `criteria`, `task_resources`, `completion_evidence`.

**Failure scenarios**
- FS-TSK-1: Concurrent edits → optimistic concurrency with a `version` column; the loser gets 409 and a refreshed view.
- FS-TSK-2: Agent run fails permanently → task returns to `ready` with `execution_owner` unchanged and a notification offering "do it myself" (reassign to user) or "retry".
- FS-TSK-3: Quick-add parse fails → falls back to a plain-title draft task.

### 3.5 Dependencies

**User stories**
- US-DEP-1: As a user, I see why a task is blocked and what unblocks it.
- US-DEP-2: As a user, I add or remove "this must happen first" links.

**Functional requirements**
- FR-DEP-1: Finish-to-start dependencies between tasks within the same user's data (cross-goal allowed).
- FR-DEP-2: Cycle detection on insert (deterministic, recursive CTE in a transaction); cycle → reject.
- FR-DEP-3: Readiness: a task is *actionable* iff status ∈ {`ready`,`scheduled`} and all predecessors are `done`. Non-actionable tasks with unmet predecessors show as `blocked` (derived), with the blocking list.
- FR-DEP-4: Critical path per goal computed from estimates (longest path in DAG) and used by NBA ranking and milestone risk.
- FR-DEP-5: Cancelling a predecessor prompts: remove the dependency or cancel dependents.

**Acceptance criteria**
- AC-DEP-1: Inserting A→B when B→…→A exists fails with a 409 naming the cycle.
- AC-DEP-2: Completing the last predecessor makes the dependent actionable and triggers NBA recompute within 5 s.

**Data**: `task_dependencies`.

**Failure scenarios**
- FS-DEP-1: AI proposal contains a cycle → proposal validation rejects that edge and flags it; the rest of the proposal remains reviewable.
- FS-DEP-2: Dependency on a cancelled task → treated as unmet until resolved by the user (FR-DEP-5).

### 3.6 Scheduling

**User stories**
- US-SCH-1: As a user, my tasks are placed into my available time so I know when I'll do them.
- US-SCH-2: As a user, I'm told when my plan doesn't fit before it's too late.
- US-SCH-3: As a user, I see a "Today" view with the next best action at the top.

**Functional requirements**
- FR-SCH-1: Deterministic scheduler (pure function) allocates the human portion of tasks (`estimated_human_minutes`) into availability windows: topological order by dependencies, then earliest-deadline-first, tie-break by priority then critical-path slack. Respects estimates, energy preference windows (optional), and a max daily load (default 80% of available time).
- FR-SCH-2: Output: `task_schedules` (task_id, start, end) and an infeasibility report (tasks whose scheduled end > due_at, with shortfall minutes).
- FR-SCH-3: Re-schedule triggers: task created/updated/completed, dependency change, availability change, day rollover (00:05 local), missed block.
- FR-SCH-4: `ai` tasks are not placed in the user's calendar; their *review* step is (`block_type = review`, `estimated_human_minutes` or 15 min default). `collaborative` tasks get a work block after their agent phase finishes.
- FR-SCH-5: Next Best Action ranking (deterministic): score = w1·urgency(due_at, slack) + w2·critical_path + w3·priority + w4·goal_priority + w5·fit(estimate vs time left today) − w6·recent_deferrals. Weights are config. Only actionable tasks with human work (`human`, `collaborative` after its agent phase) or pending review/approval items are eligible.
- FR-SCH-6: Pinned blocks: a user may pin a task to a time; the scheduler treats pins as fixed.

**Acceptance criteria**
- AC-SCH-1: Same inputs → identical schedule (property test).
- AC-SCH-2: A dependent task is never scheduled before its predecessor's block ends.
- AC-SCH-3: Infeasible plan produces a report within one job run and an `at_risk` notification.
- AC-SCH-4: Scheduling 500 tasks over 90 days completes in < 2 s server-side.

**Data**: `task_schedules`, `schedule_runs`, `availability_windows`, `availability_exceptions`.

**Failure scenarios**
- FS-SCH-1: Missing estimate → default 30 min with a "rough estimate" flag.
- FS-SCH-2: Overlapping triggers → schedule job is debounced per user (single concurrency key) so the last state wins.
- FS-SCH-3: User ignores scheduled blocks repeatedly → accountability flow (3.10) proposes re-plan.

### 3.7 AI research

**User stories**
- US-RES-1: As a user, UNBOUND researches what I need to know (e.g. "best half-marathon training plans for beginners") and gives me a cited summary.
- US-RES-2: As a user, I can see the sources and judge them.
- US-RES-3: As a user, I can ask follow-up questions on a research result.

**Functional requirements**
- FR-RES-1: Research runs for tasks with `research_required = true`, using `research_requirements` (question, output spec, depth). Pure research tasks have `kind = research` and execution owner `ai`; `collaborative` tasks run research first, then hand to the user.
- FR-RES-2: The research agent may use only read-only tools: web search, page fetch, and reading the user's own goal context (AGENT_DESIGN.md §5).
- FR-RES-3: Every factual claim in a research report links to ≥1 stored source (URL, title, fetched_at, excerpt). Reports without citations fail validation.
- FR-RES-4: Budgets per run: max tool calls (default 25), max tokens, max wall time (10 min), max cost (configurable). Exceeding a budget ends the run with partial results marked as such.
- FR-RES-5: Output is stored as a `task_artifacts` row (`artifact_type = research_report`) with its sources as `task_resources` (`resource_type = source`), reviewable and usable as evidence.

**Acceptance criteria**
- AC-RES-1: A completed report renders with numbered citations that resolve to stored sources.
- AC-RES-2: A run that hits its budget is marked `partial`, never `succeeded`.
- AC-RES-3: Research never invokes a tool outside its allowlist (enforced in code, covered by test).

**Data**: `task_artifacts`, `task_resources`, `agent_runs`, `agent_actions`.

**Failure scenarios**
- FS-RES-1: Search provider outage → retries with backoff; after max retries the run fails and the task returns to `ready`.
- FS-RES-2: Pages unreachable or paywalled → noted as excluded sources.
- FS-RES-3: Prompt injection in fetched content → fetched text is treated as data, the agent has no consequential tools in research runs, and output is schema-validated (SECURITY.md §6).
- FS-RES-4: Conflicting sources → report must surface the disagreement rather than pick silently.

### 3.8 Agent execution

**User stories**
- US-AGT-1: As a user, UNBOUND does tasks it can do (research, drafting a plan, writing an email draft, preparing a checklist) without my effort.
- US-AGT-2: As a user, I see what the agent is doing and what it did, step by step.
- US-AGT-3: As a user, I can stop a running agent.

**Functional requirements**
- FR-AGT-1: Agent runs are durable background jobs (Inngest) with per-step retries and idempotency keys.
- FR-AGT-2: Agent types in MVP: `planner` (goal → plan proposal), `researcher` (research tasks), `drafter` (produce a written deliverable: outline, draft message, checklist), `replanner` (proposal after misses/changes), `verifier` (advisory evidence assessment).
- FR-AGT-3: Every tool call is recorded in `agent_actions` (input, output summary, timing, cost) and every state-affecting outcome in `audit_logs`.
- FR-AGT-4: Tool permission classes: `read`, `internal_write` (creates proposals/artifacts only), `consequential` (requires approval). MVP ships no external-world consequential tools.
- FR-AGT-5: Cancellation: user cancel sets `cancel_requested`; the run stops before its next step and records `cancelled`.
- FR-AGT-6: Concurrency: max 3 concurrent agent runs per user; further runs queue.

**Acceptance criteria**
- AC-AGT-1: Killing the worker mid-run and restarting resumes from the last completed step without duplicating side effects.
- AC-AGT-2: The run timeline in the UI matches `agent_actions` 1:1.
- AC-AGT-3: Cancel takes effect within one step (< 30 s typical).

**Data**: `agent_runs`, `agent_actions`, `task_artifacts`, `audit_logs`, `agent_actions`.

**Failure scenarios**
- FS-AGT-1: Model returns invalid structured output → re-ask with validation errors up to 2 times, then fail the step.
- FS-AGT-2: Provider rate limit/outage → step retries with exponential backoff; provider fallback if configured.
- FS-AGT-3: Run exceeds budget → stops, `partial`, user notified.
- FS-AGT-4: Duplicate trigger events → idempotency key `(task_id, trigger, task.version)` prevents a second run.

### 3.9 Human approvals

**User stories**
- US-APR-1: As a user, I approve or reject plans and plan changes before they take effect.
- US-APR-2: As a user, I see a single inbox of everything waiting for my decision.
- US-APR-3: As a user, I can edit a proposal before approving it.

**Functional requirements**
- FR-APR-1: Consequential actions (deterministically classified, see ARCHITECTURE.md §6.3) create an `approval_request` with: action type, payload (the proposal), diff vs current state, rationale, requester (agent run or system), risk level, expiry.
- FR-APR-2: MVP consequential actions: apply an AI plan or re-plan; move a goal or milestone target date; cancel tasks in bulk (>3); mark a criterion verified based on AI assessment; reassign ownership to the agent. With autonomy `ask_always`, every AI-originated change is an approval.
- FR-APR-3: Decisions: `approved`, `approved_with_edits`, `rejected`, `expired`. Applying an approval is transactional and checks that the target's `version` still matches; otherwise the approval becomes `stale` and a new proposal is generated.
- FR-APR-4: Expiry default 7 days; expired requests have no effect.
- FR-APR-5: The approval inbox is reachable from every screen and counted in the nav.

**Acceptance criteria**
- AC-APR-1: No code path applies a consequential action without an `approved*` record (enforced by a single `applyApproved()` function; test asserts all writers go through it).
- AC-APR-2: Approving a stale proposal does not change state and shows "This changed since it was proposed".
- AC-APR-3: Each decision writes an audit event with the user id and timestamp.

**Data**: `approval_requests`, `audit_logs`.

**Failure scenarios**
- FS-APR-1: Double-click approve → idempotent by request id.
- FS-APR-2: Proposal references deleted entities → validation marks it stale.
- FS-APR-3: User never responds → expiry + a reminder notification at 24 h and 6 days.

### 3.10 Accountability

**User stories**
- US-ACC-1: As a user, I commit to doing specific tasks this week and see if I kept my commitments.
- US-ACC-2: As a user, UNBOUND checks in when I fall behind and helps me recover rather than nagging.
- US-ACC-3: As a user, I get a weekly review of outcomes, misses and the plan ahead.

**Functional requirements**
- FR-ACC-1: Weekly commitment: user selects tasks for the week (pre-filled from schedule); stored as `commitments`.
- FR-ACC-2: Deterministic detectors: missed due date, missed scheduled block (no start within block + 2 h), deferral count ≥3, milestone `at_risk`, goal with no activity for N days (default 7).
- FR-ACC-3: Each detection creates an `accountability_event` and, at thresholds, a check-in: a short question (what got in the way?) with options: reschedule, shrink scope, split task, hand to agent, drop.
- FR-ACC-4: Choosing "help me re-plan" triggers the `replanner` agent → approval request.
- FR-ACC-5: Weekly review (user-chosen day, default Sunday 18:00 local): criteria verified, commitments kept vs missed, upcoming week. Numbers are computed deterministically; AI may write the narrative paragraph.
- FR-ACC-6: Commitment reliability = kept ÷ committed over trailing 4 weeks.

**Acceptance criteria**
- AC-ACC-1: A task past due by 1 h produces exactly one accountability event (idempotent detector).
- AC-ACC-2: Weekly review numbers match a SQL recomputation from source tables.

**Data**: `commitments`, `accountability_events`, `check_ins`, `weekly_reviews`.

**Failure scenarios**
- FS-ACC-1: User on vacation → availability exception suppresses detectors for that range.
- FS-ACC-2: Too many check-ins → max 1 check-in per day per goal (throttle).

### 3.11 Outcome verification

**User stories**
- US-VER-1: As a user, I prove I hit a milestone or outcome by attaching evidence or recording a metric.
- US-VER-2: As a user, UNBOUND tells me whether my evidence actually meets the criterion, and I make the final call.
- US-VER-3: As a user, I see a record of what was achieved, when, and on what evidence.

**Functional requirements**
- FR-VER-1: Verification methods per criterion: `self_attest` (user confirms), `evidence` (requires ≥1 evidence item), `metric` (a recorded value satisfying comparator/target), `ai_assisted` (verifier agent assesses evidence, user confirms).
- FR-VER-2: Evidence types: file (Supabase Storage), link, note, metric value, agent artifact.
- FR-VER-3: Criterion lifecycle: `unverified → pending_verification → verified | rejected` (+ `waived`, which requires approval and is excluded from progress).
- FR-VER-4: AI assessment is advisory: it produces `{verdict: meets|does_not_meet|insufficient, rationale, cited_evidence_ids}` and the human decides. Accepting an AI `meets` verdict counts as the human decision; overriding is allowed and recorded.
- FR-VER-5: Verified accomplishments are immutable records (`verifications`); un-verifying requires a new record, never an update.
- FR-VER-6: Goal completion page ("Verified accomplishment"): criteria, evidence, dates, and timeline.

**Acceptance criteria**
- AC-VER-1: A `metric` criterion "≥ 21.1 km" is verified only by a recorded value ≥ 21.1 in km.
- AC-VER-2: An `evidence` criterion cannot be verified with zero evidence items.
- AC-VER-3: Verifying the last required criterion of an active goal transitions it to `achieved` and creates the accomplishment record in the same transaction.

**Data**: `criteria`, `completion_evidence`, `verifications`.

**Failure scenarios**
- FS-VER-1: Uploaded file is malicious or huge → size limit 25 MB, MIME allowlist, stored private, never executed.
- FS-VER-2: AI verifier unavailable → user can self-decide; criterion is labelled "verified without AI check".
- FS-VER-3: Evidence is a link that later dies → we store title and fetched snapshot metadata at submission time.

### 3.12 Notifications

**User stories**
- US-NOT-1: As a user, I'm told when something needs me (approval, review, at-risk milestone), and not otherwise.
- US-NOT-2: As a user, I get a morning plan and a weekly review.
- US-NOT-3: As a user, I control channels and quiet hours.

**Functional requirements**
- FR-NOT-1: Channels: in-app (realtime via Supabase Realtime) and email. Web push is post-MVP.
- FR-NOT-2: Notification types: `approval_needed`, `review_needed`, `agent_run_finished`, `agent_run_failed`, `task_due_soon`, `milestone_at_risk`, `check_in`, `daily_plan`, `weekly_review`, `goal_achieved`.
- FR-NOT-3: Deterministic routing by type × preferences; quiet hours defer non-urgent email; max 3 non-digest emails per day per user, overflow rolls into the next digest.
- FR-NOT-4: Dedup key per (user, type, subject_id, window) prevents duplicates.
- FR-NOT-5: Each notification deep-links to the item; all are markable read.

**Acceptance criteria**
- AC-NOT-1: An approval created during quiet hours appears in-app immediately and by email after quiet hours end.
- AC-NOT-2: Retrying the send job does not send the email twice (idempotent provider key).

**Data**: `notifications`, `user_preferences`, `notification_deliveries`.

**Failure scenarios**
- FS-NOT-1: Email provider down → retries with backoff for 24 h; in-app still delivered.
- FS-NOT-2: Bounced address → email channel disabled with in-app banner.

---

## 4. Key screens (MVP)

1. **Onboarding**: time zone, availability, first goal.
2. **Goal intake**: describe → clarifying questions → proposed plan (approval).
3. **Today**: NBA card, today's schedule, pending approvals and reviews.
4. **Goal detail**: outcome criteria and progress, milestones, task list/graph, activity.
5. **Task detail**: DoD, criteria, subtasks, dependencies, evidence, agent run timeline.
6. **Approvals inbox**.
7. **Weekly review**.
8. **Settings**: profile, availability, autonomy, notifications, export/delete.
9. **Accomplishment record**: verified goal page.

## 5. Minimum vertical slice

The smallest end-to-end experience that proves the product, from goal creation to verified accomplishment. It is defined in detail in [ROADMAP.md §2](ROADMAP.md#2-minimum-vertical-slice) and summarized here:

1. Sign up and complete onboarding (time zone, working hours, available time, communication style, primary objectives).
2. Create a goal; answer clarifying questions.
3. Planner agent proposes outcome criteria, milestones, tasks (with DoD, owners, estimates, dependencies).
4. User reviews and approves (approval gate) → goal `active`.
5. Scheduler places user tasks; Today shows the NBA.
6. An `ai` research task runs, producing a cited report; the user reviews and accepts it.
7. User completes their tasks and attaches evidence.
8. A milestone completes when its criteria are verified.
9. User records the outcome metric/evidence; AI-assisted verification advises; user confirms.
10. Goal becomes `achieved`; the accomplishment record shows the evidence trail; audit log shows every agent action and approval.

## 6. Success metrics (MVP)

| Metric | Definition | Target (first cohort) |
|---|---|---|
| Plan acceptance | Plans approved (with or without edits) ÷ plans proposed | ≥ 70% |
| Activation | Users with an active goal and ≥1 verified criterion within 14 days | ≥ 40% |
| Agent leverage | Agent-completed (accepted) tasks ÷ all done tasks | ≥ 25% |
| Commitment reliability | Kept ÷ committed, trailing 4 weeks | Trend up |
| Verified outcomes | Goals achieved ÷ goals activated at 90 days | Baseline |
| Agent quality | Agent outputs accepted without changes | ≥ 60% |

## 7. Open questions

1. Web search provider for the researcher (candidates: Tavily, Brave Search API, Exa). Needed before Milestone M4.
2. Email provider (candidates: Resend, Postmark). Needed before M5.
3. Default LLM provider and model; the abstraction makes this swappable (AGENT_DESIGN.md §3).
4. Inngest vs Trigger.dev: this plan assumes **Inngest** (ARCHITECTURE.md §7) for its native step memoization and concurrency keys on Vercel.
5. Whether Google Calendar read sync is in MVP or immediately after.
