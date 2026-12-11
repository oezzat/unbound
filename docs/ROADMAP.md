# UNBOUND — Roadmap

Status: Draft v0.1 · Last updated: 2026-12-11

Related: [PRD.md](PRD.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [DATA_MODEL.md](DATA_MODEL.md) · [AGENT_DESIGN.md](AGENT_DESIGN.md) · [SECURITY.md](SECURITY.md)

---

## 1. Milestones

Each milestone ends with: tests passing in CI, docs updated, and a written list of remaining limitations.

| # | Milestone | Scope | Exit criteria |
|---|---|---|---|
| M0 | Foundations | Next.js + TypeScript, Tailwind + shadcn/ui, Supabase Auth (signup, login, logout, recovery), protected routes, responsive app shell, Zod env validation, `AppError` handling, pino logging, Inngest wiring, Vitest + Playwright, GitHub Actions CI, dev/prod env configs, onboarding (time zone, working hours, available time, communication style, primary objectives), `.env.example`, setup docs | A new user can sign up, confirm, log in, complete onboarding and land on an empty Today screen; auth/onboarding E2E green; RLS tests green on profile tables |
| M1 | Data layer | Full schema from DATA_MODEL.md as migrations, composite FKs, indexes, constraints, RLS on every table, cycle-safe dependencies, transactional transition functions with optimistic concurrency, generated TS types, repository functions | Repository + RLS + transition tests green; invariants §5 of DATA_MODEL.md covered by tests |
| M2 | Goals, milestones, tasks (manual) | CRUD UI and server actions; task detail with DoD, criteria, subtasks, dependencies, resources; quick-add (non-AI parse first); goal/task lifecycles | A user can build a full plan by hand and move tasks through their lifecycle; derived `blocked` visible |
| M3 | AI planning + approvals | LLM abstraction (Anthropic + OpenAI adapters), goal intake conversation with clarifying questions, planner agent, proposal validation, approval inbox, `apply_approved()`, audit log UI | Goal → clarifications → plan proposal → approve (with edits) → active goal; invalid AI output never reaches the DB |
| M4 | Scheduling + Next Best Action | Availability management, deterministic scheduler, task_schedules, infeasibility report, milestone risk, Today view with NBA, debounced reschedule job | Property tests green; Today shows a ranked NBA; infeasible plan produces an at-risk notice |
| M5 | Agent execution: research and drafting | Researcher (web search + fetch with SSRF guard), drafter, agent run timeline, cancel/retry, budgets and daily cost cap, review flow (accept / request changes), collaborative tasks | An `ai` research task produces a cited report the user accepts; a crash mid-run resumes without duplication |
| M6 | Verification, accountability, notifications | Criteria verification methods, evidence upload, verifier agent (advisory), goal/milestone completion cascade, miss detectors, check-ins, replanner, weekly commitments and review, in-app + email notifications with quiet hours | A goal reaches `achieved` only through verified criteria; misses produce one check-in; approvals during quiet hours email afterwards |
| M7 | Vertical slice hardening → MVP | End-to-end Playwright for the slice below, security checklist (SECURITY.md §10), data export/deletion, evals baseline, production deploy | Release gate passed; slice runs against production with a real account |

Post-MVP candidates: Google Calendar read sync then write-back (via `integrations`), external action tools behind approvals (send email from Gmail), web push, mobile PWA, shared goals and workspaces, autonomy level `autonomous` for low-risk actions.

## 2. Minimum vertical slice

The thinnest path that shows the complete experience from goal creation to verified accomplishment. It spans M0–M6 but only the parts listed here; everything else in those milestones can follow.

| Step | User experience | System parts exercised |
|---|---|---|
| 1 | Sign up, confirm email, onboarding (time zone, working hours, available time, communication style, primary objective) | Supabase Auth, profiles, user_preferences, availability_windows, RLS |
| 2 | Turn the primary objective into a goal and answer 2–5 clarifying questions | goals, conversations/messages, planner prompt |
| 3 | Review the proposed plan: outcome criteria, milestones, tasks with DoD, execution owner, estimates, dependencies; edit and approve | planner agent, proposal validation, approval_requests, `apply_approved()`, audit_logs |
| 4 | Goal is active; Today shows the schedule and the Next Best Action | transition_goal, scheduler, task_schedules, NBA ranker |
| 5 | A research task (execution owner `ai`) runs in the background; the user watches its timeline and accepts the cited report | Inngest, researcher, agent_runs/agent_actions, task_artifacts, task_resources |
| 6 | User completes their own tasks, attaching evidence; a milestone completes when its criteria are verified | transition_task, completion_evidence, verifications, decide_verification cascade |
| 7 | User records the goal's outcome (metric or evidence); AI assessment advises; user confirms | verifier agent, criteria, verifications |
| 8 | Goal becomes `achieved`; the accomplishment page shows criteria, evidence and timeline | transition_goal guard, accomplishment view, notifications |

Deliberately left out of the slice: weekly commitments and reviews, replanner, email delivery (in-app only), drafter, quiet hours, export/deletion. They are in M6–M7.

Slice demo goal for testing: "Run my first 10K by 2027-03-01" with outcome criterion `metric: distance ≥ 10 km within one run`, a research task "Find a beginner 8-week 10K plan suited to 3 runs/week", and human tasks for the training weeks.

## 3. Dependencies and decisions needed

| Needed by | Item | Owner |
|---|---|---|
| M0 | GitHub repo (done: oezzat/unbound) | Omar |
| M0 | Supabase project URL, anon key, service-role key (dev and prod projects) | Omar |
| M0 | Vercel project linked to the repo | Omar |
| M0 | Inngest account (event + signing keys) | Omar |
| M3 | LLM API key (Anthropic and/or OpenAI) | Omar |
| M5 | Web search provider and key (PRD open question #1) | Omar |
| M6 | Email provider and key (PRD open question #2) | Omar |

Local development and CI need none of these: they run against a local Supabase stack and the Inngest dev server.

## 4. Order of work for the next prompts

1. Commit these docs to the repo.
2. M0 Foundations (prompt: initialize the application).
3. M1 Data layer (prompt: design and implement the PostgreSQL database).
4. Then M2 onward, in order.
