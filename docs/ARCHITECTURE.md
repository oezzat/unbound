# UNBOUND — Technical Architecture

Status: Draft v0.1 · Last updated: 2026-12-11

Related: [PRD.md](PRD.md) · [DATA_MODEL.md](DATA_MODEL.md) · [AGENT_DESIGN.md](AGENT_DESIGN.md) · [SECURITY.md](SECURITY.md) · [ROADMAP.md](ROADMAP.md)

---

## 1. Architectural drivers

1. **Correctness of state over cleverness.** Lifecycles, scheduling, dependencies and permissions are deterministic and testable.
2. **AI proposes, code disposes.** LLM output becomes validated proposals; only deterministic services mutate domain state.
3. **Durability.** Agent and scheduling work runs as durable, retryable, idempotent background jobs.
4. **Auditability.** Every agent action and every approval is recorded.
5. **Isolation.** Every user-owned row is protected by Postgres row-level security (RLS).
6. **Simplicity.** One Next.js application (a modular monolith) plus Supabase plus a job runner. No microservices.

## 2. System context

```
               ┌─────────────────────────────────────────────────────────┐
   Browser ───►│  Next.js app on Vercel (App Router, TypeScript)         │
   (React,     │                                                         │
   shadcn/ui)  │  UI (RSC + client)   Server Actions / Route Handlers    │
               │          │                    │                         │
               │          ▼                    ▼                         │
               │   ┌──────────────── Domain layer (src/server) ───────┐  │
               │   │ goals · tasks · deps · scheduling · approvals ·  │  │
               │   │ verification · accountability · notifications   │  │
               │   └───────┬──────────────────────┬───────────────────┘  │
               │           │                      │ emits events         │
               │           ▼                      ▼                      │
               │   Supabase client (user JWT,   Inngest client           │
               │   RLS enforced)                (/api/inngest handler)   │
               └───────────┬──────────────────────┬──────────────────────┘
                           │                      │
            ┌──────────────▼───────┐   ┌──────────▼─────────────────────┐
            │ Supabase             │   │ Inngest (durable functions)     │
            │  Postgres + RLS      │◄──┤  agent runs · scheduler ·       │
            │  Auth · Storage ·    │   │  detectors · notifications      │
            │  Realtime            │   └──────────┬─────────────────────┘
            └──────────────────────┘              │
                                       ┌──────────▼───────────┐
                                       │ External providers    │
                                       │ LLM (via abstraction) │
                                       │ Web search · Email    │
                                       └───────────────────────┘
```

Inngest calls back into the same Next.js deployment at `/api/inngest`; job code lives in the same repository and reuses the domain layer.

## 3. Deterministic vs probabilistic responsibilities

| Layer | Deterministic (owns state) | Probabilistic (advises) |
|---|---|---|
| Domain services | State machines, guards, validation, `applyApproved()` | — |
| Scheduler | `schedule(input) → {blocks, infeasible}` pure function | — |
| NBA ranker | `rank(tasks, now, prefs) → ordered list` pure function | Rationale sentence (optional) |
| Proposal pipeline | Zod parse, referential checks, cycle checks, diff, classify for approval | Generates plan/re-plan JSON |
| Agent runtime | Tool allowlist, budgets, retries, idempotency, cancellation, audit | Tool selection, content |
| Verification | Method rules, decision recording, goal/milestone transitions | Evidence assessment verdict |
| Notifications | Routing, throttling, dedup, quiet hours | Digest wording |

Enforcement: the `ai` module has **no import access** to domain write services (lint rule `no-restricted-imports`). Agents return proposals; job orchestration code (deterministic) hands proposals to the domain layer.

## 4. Code organization

```
unbound/
  src/app/                  Next.js App Router (src/ directory layout)
    (marketing)/            public pages
    (auth)/                 login, signup, forgot-password; auth/confirm + auth/reset-password for email links
    (app)/                  protected: today, goals, tasks, approvals, review, settings, onboarding
    api/inngest/route.ts    Inngest serve handler
    api/...                 route handlers for webhooks/uploads only
  src/
    server/
      domain/               pure domain logic: state machines, scheduler, ranker, validators
      services/             transactional use cases (createGoal, applyApproved, submitEvidence...)
      repo/                 typed Supabase data access
      jobs/                 Inngest functions (thin: orchestrate services + ai)
      ai/                   LLM abstraction, prompts, schemas, agents, tools
      notifications/        routing + channels
      audit/                audit writer
      env.ts                Zod-validated environment
      logger.ts             structured logging (pino)
      errors.ts             typed errors → HTTP / UI mapping
    lib/                    shared client/server utils (dates, zod schemas)
    components/             UI (shadcn/ui based)
  supabase/
    migrations/             SQL migrations (source of truth for schema + RLS)
    seed.sql
  tests/
    unit/  integration/  rls/  e2e/ (Playwright)
  docs/
```

Rules:
- `src/server/domain` has no I/O; it is exhaustively unit-tested.
- All writes go through `src/server/services`, each a single DB transaction (Postgres function or Supabase RPC where atomicity spans tables).
- Server Actions are the primary mutation API for the UI; route handlers only for Inngest, uploads and webhooks.

## 5. Lifecycles (deterministic state machines)

### 5.1 Goal
```
draft → planning → active ⇄ paused
                     │
                     ├─► achieved   (all required outcome criteria verified)
                     └─► abandoned  (user)
active → planning     (all milestones cancelled, or user requests a re-plan)
```

### 5.2 Task
```
draft ──(owner, due_at, DoD, ≥1 criterion)──► ready
ready ──(scheduler places block)──► scheduled            [human, collaborative]
ready|scheduled ──(user starts)──► in_progress           [human]
ready ──(agent run starts)──► in_progress                [ai, collaborative]
in_progress ──(agent output)──► awaiting_review          [ai]
in_progress ──(agent phase done)──► in_progress          [collaborative: human phase begins, work block scheduled]
in_progress ──(user submits evidence/marks done)──► awaiting_review   (if any criterion needs verification)
in_progress ──(all criteria self_attest)──► done
awaiting_review ──(accepted + criteria verified)──► done
awaiting_review ──(changes requested)──► ready
any non-terminal ──► cancelled
```
Pending approvals do not change task status; they set `tasks.pending_approval_id`, which blocks conflicting edits until decided.

`blocked` is **derived**, not stored: a task with unmet predecessors is displayed as blocked and is ineligible for scheduling/NBA/agent runs. Storing it would create two sources of truth.

### 5.3 Criterion
`unverified → pending_verification → verified | rejected`, `rejected → pending_verification`, and `→ waived` (approval required).

### 5.4 Agent run
`queued → running → succeeded | partial | failed | cancelled`.

### 5.5 Approval request
`pending → approved | approved_with_edits | rejected | expired | stale`.

All transitions are implemented in `src/server/domain/state/*.ts` as transition tables and mirrored by Postgres CHECK constraints on allowed values; transition validity is enforced in services (and for the highest-risk transitions, in SQL functions).

## 6. API boundaries

### 6.1 Client ↔ server
- **Reads**: React Server Components query Supabase with the user's session (RLS applies). Client components use Supabase Realtime for live updates to `tasks`, `agent_runs`, `approval_requests`, `notifications`.
- **Writes**: Server Actions, each validated with Zod, calling exactly one service. Returns `Result<T, AppError>`.

| Area | Server actions (MVP) |
|---|---|
| Profile | `updateProfile`, `setAvailability`, `completeOnboarding`, `requestExport`, `requestDeletion` |
| Goals | `createGoal`, `answerClarifications`, `requestPlan`, `updateGoal`, `setGoalStatus` |
| Milestones | `createMilestone`, `updateMilestone`, `reorderMilestones`, `cancelMilestone` |
| Tasks | `createTask`, `quickAddTask`, `updateTask`, `startTask`, `completeTask`, `cancelTask`, `assignOwner`, `requestChanges`, `acceptAgentOutput` |
| Dependencies | `addDependency`, `removeDependency` |
| Scheduling | `pinBlock`, `unpinBlock`, `deferTask` |
| Approvals | `decideApproval` |
| Verification | `submitEvidence`, `recordMetric`, `requestAiAssessment`, `decideVerification` |
| Accountability | `setWeeklyCommitments`, `answerCheckIn` |
| Agent | `cancelAgentRun`, `retryAgentRun` |
| Notifications | `markRead`, `updateNotificationPreferences` |

### 6.2 Server ↔ jobs (events)
Services emit typed events (Zod-schema'd, versioned) via `inngest.send`. Events are emitted **after commit** using an outbox table (`outbox_events`) drained by a cron function, guaranteeing no lost events if `send` fails.

| Event | Emitted by | Consumed by |
|---|---|---|
| `goal/plan.requested` | `requestPlan` | `planGoal` |
| `task/agent.ready` | task → ready with execution_owner `ai` or `collaborative` | `runAgentTask` |
| `task/changed` | any task/dep/availability change | `rescheduleUser` (debounced) |
| `approval/decided` | `decideApproval` | `applyApproval`, notifications |
| `evidence/submitted` | `submitEvidence` | `assessEvidence` (if ai_assisted) |
| `agent/run.finished` | agent jobs | notifications |
| `notification/created` | notification service | `deliverNotification` |
| cron | — | `detectMisses` (15 min), `dailyRollover` (hourly, per-user local midnight), `weeklyReview` (hourly, per-user local schedule), `expireApprovals` (hourly), `drainOutbox` (1 min) |

### 6.3 Approval classification
`classifyAction(action, prefs) → 'auto' | 'approval_required'` is a pure function. MVP table:

| Action | `consequential_only` | `ask_always` |
|---|---|---|
| Apply AI plan / re-plan | approval | approval |
| AI creates subtasks on an `ai` task | auto | approval |
| Change goal/milestone target date | approval | approval |
| Bulk cancel (> 3 tasks) | approval | approval |
| Waive criterion | approval | approval |
| AI research artifact attached to own task | auto | auto |
| External-world action (post-MVP tools) | approval | approval |

User-originated direct edits through the UI are themselves the user's decision and need no approval, except waiving criteria.

### 6.4 Server ↔ external providers
All external calls go through adapters in `src/server/ai/providers/*`, `src/server/search/*`, `src/server/notifications/email/*`. Keys are read only from server env (SECURITY.md §4).

## 7. Background processing

**Choice: Inngest.** Durable step functions with memoized `step.run`, retries, `concurrency` keys, `debounce`, `throttle`, cron, and a Vercel-native serve handler. Trigger.dev remains a viable alternative; the `jobs/` layer is thin so switching is contained.

Conventions:
- Every function declares `id`, `retries` (default 4, exponential backoff), and an idempotency key derived from event data.
- Every side-effecting `step.run` is idempotent: DB writes use natural keys / upserts; emails use provider idempotency keys.
- Per-user concurrency: `rescheduleUser` concurrency 1 keyed on `user_id` with 5 s debounce; agent runs concurrency 3 keyed on `user_id`.
- Cancellation: `cancelOn` matching `agent/run.cancel` with the same `run_id`, plus a `cancel_requested` check between steps.
- Failure handler (`onFailure`) marks the domain record `failed`, writes audit, and notifies.

### 7.1 Key workflows

**Plan a goal (`planGoal`)**
1. Load goal, intake conversation, profile (step).
2. Planner agent → `PlanProposal` JSON (step; LLM).
3. Validate: schema, referential integrity, DAG check, dates ≤ goal target, every task has DoD/owner/criteria (step; deterministic). Invalid parts → one repair attempt with errors fed back to the planner, then fail with partial proposal flagged.
4. Persist as `approval_request(type=apply_plan)` with diff (step).
5. Notify `approval_needed`.

**Apply an approval (`applyApproval`)**
1. Lock target, compare `version`; mismatch → `stale`.
2. Apply payload transactionally via `applyApproved()` (SQL function).
3. Audit event; emit `task/changed`, and `task/agent.ready` for ready `ai`/`collaborative` tasks.

**Run an agent task (`runAgentTask`)**: see AGENT_DESIGN.md §4.

**Reschedule (`rescheduleUser`)**
1. Load availability, pins, tasks with human work (actionable and blocked), deps.
2. `schedule()` pure function.
3. Replace future unpinned `task_schedules` in one transaction; write `schedule_runs` with infeasibility report.
4. Recompute milestone risk; if newly `at_risk`, create notification + accountability event.

**Detect misses (`detectMisses`)**: SQL queries for overdue tasks and missed blocks; insert `accountability_events` with unique `(task_id, kind, period)`; threshold → check-in notification.

**Verification (`assessEvidence`)**: verifier agent → `Assessment`; stored on `verifications` as advisory; notify `review_needed`. Human `decideVerification` finalizes.

## 8. Agent orchestration model (summary)

Orchestration is **code-driven, not agent-driven**: deterministic workflows decide *which* agent runs, *when*, with *what* tools and budget. Each agent is a bounded tool-use loop producing a typed result. There is no free-roaming supervisor agent in MVP. Details in [AGENT_DESIGN.md](AGENT_DESIGN.md).

## 9. Cross-cutting concerns

### 9.1 Environment validation
`src/server/env.ts` parses `process.env` with Zod at boot (server) and a separate public schema for `NEXT_PUBLIC_*`. Missing/invalid → process fails fast with a list of offending variable names (values never logged).

### 9.2 Error handling
- `AppError` hierarchy: `ValidationError(422)`, `NotFoundError(404)`, `ConflictError(409)`, `ForbiddenError(403)`, `RateLimitError(429)`, `ExternalServiceError(502)`, `InternalError(500)`.
- Services throw `AppError`; Server Action wrapper converts to `Result` with a user-safe message and an error id; unknown errors are logged with stack and mapped to `InternalError`.
- Next.js `error.tsx` boundaries per route group; `global-error.tsx` for root.

### 9.3 Logging and observability
- `pino` JSON logs with `request_id`, `user_id` (hashed in prod logs), `job_id`, `run_id`. Redaction list for tokens, emails, and authorization headers.
- LLM calls log model, latency, tokens, cost — never prompt contents in production logs (prompts are stored in `agent_actions` under RLS instead).
- Error tracking: Sentry (post-M0 optional; pluggable).

### 9.4 Time
All timestamps `timestamptz` in UTC. All "day" logic (rollovers, quiet hours, weekly review) is computed in the user's IANA time zone with `date-fns-tz`/`Temporal` polyfill, in pure functions with tests across DST transitions.

### 9.5 Testing
| Layer | Tool | What |
|---|---|---|
| Domain | Vitest | state machines, scheduler (property tests via fast-check), ranker, classifier |
| Services | Vitest + local Supabase | transactions, guards |
| RLS | Vitest + pg (two JWTs) | each table: user A cannot read/write user B |
| AI | Vitest with recorded fixtures | schema validation, repair loop, tool allowlist; **evals** run separately, not in CI gate |
| E2E | Playwright | auth, onboarding, vertical slice |

### 9.6 Environments and CI/CD
| Env | Hosting | Supabase | Inngest |
|---|---|---|---|
| local | `next dev` | `supabase start` (Docker) | Inngest dev server |
| preview | Vercel preview per PR | staging project | Inngest branch env |
| production | Vercel production | production project | Inngest production |

GitHub Actions on PR: install → typecheck → lint → unit → start local Supabase → migrations → RLS + integration tests → build → Playwright (against local stack). On merge to `main`: `supabase db push` to production (manual approval environment) then Vercel production deploy.

## 10. Scalability posture (MVP)
Target: 10k users, 1M tasks. Postgres indexes on `(user_id, status)`, `(user_id, due_at)`, dependency lookups; scheduler runs per user and is bounded (≤ 500 tasks, ≤ 90-day horizon). No caching layer needed for MVP.

## 11. Decision log
| # | Decision | Rationale |
|---|---|---|
| D1 | Modular monolith in Next.js | Brief: avoid unnecessary microservices |
| D2 | Inngest for jobs | Durable steps + concurrency/debounce on Vercel |
| D3 | `blocked` derived, not stored | Single source of truth (dependencies) |
| D4 | Outbox for events | No lost events between DB commit and job dispatch |
| D5 | Single-user tenancy (`user_id`) in MVP with RLS | Simplest correct isolation; workspaces later via `workspace_id` migration |
| D6 | No external consequential tools in MVP | Brief: no mocks presented as operational; approvals proven on internal actions |
| D7 | Proposals, not direct AI writes | Brief: deterministic state transitions |
