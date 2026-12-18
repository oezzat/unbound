# UNBOUND

An AI-powered personal execution system that turns goals into verified accomplishments.

**Status:** M0 Foundations and M1 Data layer are done: authentication, onboarding, the full core schema with row-level security and transactional state transitions, typed repositories, background jobs, tests and CI. See the [roadmap](docs/ROADMAP.md).

## Quick start

```bash
pnpm install
pnpm db:start
cp .env.example .env.local   # then paste the local keys, see docs/SETUP.md
pnpm dev
```

To look at the interface without a database: `UNBOUND_PREVIEW=1 pnpm dev` (sample data, no sign-in, dev only).

Full instructions: [docs/SETUP.md](docs/SETUP.md).

## Stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 + shadcn/ui · Supabase (Postgres, Auth, Storage) · Inngest · Zod · pino · Vitest · Playwright · GitHub Actions · Vercel

## Docs

- [PRD](docs/PRD.md): MVP product requirements across 12 core domains
- [Architecture](docs/ARCHITECTURE.md): system design, workflows, API boundaries
- [Data model](docs/DATA_MODEL.md): tables, relationships, invariants
- [Agent design](docs/AGENT_DESIGN.md): agent orchestration, tools, budgets
- [Security](docs/SECURITY.md): tenant isolation, secrets, AI safety
- [Roadmap](docs/ROADMAP.md): milestones and the minimum vertical slice
- [Scheduling](docs/SCHEDULING.md): the deterministic scheduling engine
- [Interface design](docs/DESIGN.md): screens, work states, accessibility
- [Setup](docs/SETUP.md): local development, environments, deployment

## Project layout

```
src/app/            routes: (auth) pages, (app) protected pages, auth/confirm, api/inngest
src/components/     UI (shadcn/ui-style components in components/ui)
src/server/         server-only code: env, logger, errors, auth, onboarding, jobs, repo (typed data access)
src/lib/            shared code: Supabase clients, generated DB types, route rules
supabase/           local config, migrations, email templates
tests/              unit, rls (database), e2e (Playwright)
```
