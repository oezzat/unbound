# UNBOUND — Setup

## Prerequisites

- Node.js 22+ and pnpm 10 (`corepack enable`)
- Docker (for the local Supabase stack)

## Local development

```bash
pnpm install
pnpm db:start            # starts Postgres, Auth, Storage, Realtime, Mailpit; applies supabase/migrations
cp .env.example .env.local
pnpm exec supabase status -o env   # copy ANON_KEY and SERVICE_ROLE_KEY into .env.local
pnpm dev                 # http://localhost:3000
pnpm jobs:dev            # optional, in another terminal: Inngest dev server at http://localhost:8288
```

Emails (signup confirmation, password reset) are captured by Mailpit at http://127.0.0.1:54324. Nothing is sent to real inboxes locally.

### Previewing the interface without a database

`UNBOUND_PREVIEW=1 pnpm dev` shows every screen with sample data and no sign-in (see [DESIGN.md](DESIGN.md) §8). The Supabase variables still need placeholder values. Only works under `next dev` with `APP_ENV` development or test.

### Everyday commands

| Command | What it does |
|---|---|
| `pnpm db:reset` | Recreate the local database from migrations |
| `pnpm db:new <name>` | Create a new migration file in `supabase/migrations` |
| `pnpm db:types` | Regenerate `src/lib/database.types.ts` from the local schema |
| `pnpm typecheck` / `pnpm lint` | Static checks |
| `pnpm test` | Unit tests (no services needed) |
| `pnpm test:db` | Database and row-level-security tests (needs `pnpm db:start` and `.env.local` loaded) |
| `pnpm test:e2e` | Playwright end-to-end tests (starts `pnpm dev` automatically). Set `PW_CHANNEL=chrome` to use an installed Chrome instead of `playwright install chromium` |

To load `.env.local` for `pnpm test:db`: `set -a; . ./.env.local; set +a; pnpm test:db`.

Schema changes are made **only** through migrations. Never edit the database by hand.

## Environments

| | Development | Preview | Production |
|---|---|---|---|
| App | `pnpm dev` | Vercel preview deployment per PR | Vercel production (`main`) |
| `APP_ENV` | `development` | `preview` | `production` |
| Supabase | Local stack (`pnpm db:start`) | Staging Supabase project | Production Supabase project |
| Inngest | Dev server (`INNGEST_DEV=1`) | Inngest branch environment | Inngest production |
| Email | Mailpit | Supabase SMTP (staging) | Custom SMTP provider |

The app validates its environment at startup (`src/server/env.ts`, `src/lib/env.schema.ts`) and fails fast, naming any missing variable.

## Production setup (one time)

1. **Supabase**: create a project. In Authentication → URL Configuration set Site URL to your production URL and add `https://<your-domain>/**` to redirect URLs. In Authentication → Email Templates, paste `supabase/templates/confirmation.html` (Confirm signup) and `supabase/templates/recovery.html` (Reset password). Configure custom SMTP before launch (the built-in sender is rate-limited).
2. **Migrations**: add repository secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and variable `SUPABASE_PROJECT_ID`, create a GitHub environment named `production` with required reviewers, then run the **Deploy database migrations** workflow.
3. **Inngest**: create an app, copy the event key and signing key.
4. **Vercel**: import the GitHub repository and set, for Production (and Preview with staging values):
   `APP_ENV`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`. Then sync the app in Inngest with `https://<your-domain>/api/inngest`.

`SUPABASE_SERVICE_ROLE_KEY`, `INNGEST_*` keys and the database password are secrets: keep them out of the repository and out of any `NEXT_PUBLIC_*` variable.

## CI

`.github/workflows/ci.yml` runs on every pull request and on `main`: typecheck, lint, unit tests; then a local Supabase stack, a generated-types drift check, database/RLS tests, a production build and Playwright end-to-end tests.
