# UNBOUND — Security Design

Status: Draft v0.1 · Last updated: 2026-12-11

Related: [ARCHITECTURE.md](ARCHITECTURE.md) · [DATA_MODEL.md](DATA_MODEL.md) · [AGENT_DESIGN.md](AGENT_DESIGN.md)

---

## 1. Threat model (MVP)

| Asset | Threats | Primary controls |
|---|---|---|
| User goals, tasks, evidence (personal, sometimes sensitive) | Cross-tenant access, leaked files, over-broad server queries | RLS on every table, private storage with path policies, service-role usage confined |
| Credentials and API keys | Exposure to client bundle or logs | Server-only env, `server-only` imports, log redaction |
| Agent capabilities | Prompt injection causing harmful actions or data exfiltration | No consequential tools in MVP; approval gate design; tool allowlists; SSRF guard |
| Account | Takeover, session theft | Supabase Auth (magic link, OAuth), httpOnly cookies, CSRF-safe server actions |
| Availability/cost | Runaway AI spend, abuse | Per-user budgets and daily cost caps, rate limits |

## 2. Authentication and sessions

- Supabase Auth: email + password with confirmation, magic link, Google OAuth; password recovery via email link to `/auth/reset`.
- `@supabase/ssr` cookie sessions (httpOnly, Secure, SameSite=Lax); middleware refreshes sessions and guards `(app)` routes; unauthenticated → `/login?next=…` (only same-origin relative `next` accepted, preventing open redirects).
- Onboarding gate: authenticated users without `profiles.onboarding_completed_at` are redirected to `/onboarding`.
- Server code always calls `supabase.auth.getUser()` (verifies with the auth server) rather than trusting the unverified cookie payload.

## 3. Tenant isolation (row-level security)

- RLS **enabled and forced** on every table in `public`.
- Standard policies for user-owned tables (`authenticated` role):
  - `select`: `user_id = (select auth.uid())`
  - `insert`: `with check (user_id = (select auth.uid()))`
  - `update`: `using` and `with check` same predicate (blocks moving rows to another user)
  - `delete`: same predicate, only on tables where deletion is a user action
- Append-only tables (`audit_logs`, `verifications`, `agent_actions`, `accountability_events`): select + insert only (insert where the app writes via user session; otherwise service role).
- `outbox_events`: no policies for `authenticated` (deny all).
- Cross-row consistency: references carry `user_id` and are checked by composite FKs/triggers, so a user cannot attach their task to another user's goal even by guessing ids.
- SQL functions that mutate across tables (`transition_task`, `transition_goal`, `transition_milestone`, `decide_verification`, `apply_approved`) are `SECURITY INVOKER` where possible; any `SECURITY DEFINER` function sets `search_path = ''`, checks `auth.uid()` explicitly, and is `REVOKE`d from `anon`.
- **Tests**: `tests/rls/` creates two users and asserts, per table, that user B cannot select, insert, update or delete user A's rows, and that `anon` sees nothing. These run in CI on every migration change.

### 3.1 Service role
- The service-role key is used **only** in background jobs (`src/server/jobs`) and admin scripts, through `createServiceClient()` which is importable only from `server-only` modules.
- Every service-role query must filter by an explicit `user_id` taken from the job's event; repo helpers require `userId` as a parameter (no unscoped helpers exist).
- Jobs act on behalf of a user; audit rows record `actor = system:<job>` or `agent:<name>`.

## 4. Secrets and configuration

- Secrets live only in Vercel env (prod/preview) and `.env.local` (dev, git-ignored). `.env.example` contains names and placeholders only.
- Public vars are limited to `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL`.
- `src/server/env.ts` imports `server-only`; a build-time check fails if any server secret name appears in client bundles.
- Logs redact: `authorization`, `cookie`, `*key*`, `*token*`, `password`, email addresses (hashed).
- Key rotation: documented per provider; no keys stored in the database in MVP (OAuth tokens for future integrations will be encrypted with Supabase Vault).

## 5. Storage

- Buckets private; storage policies restrict object paths to `auth.uid()` prefix.
- Uploads: 25 MB limit, MIME allowlist checked on server from magic bytes, not just extension; filenames sanitized.
- Downloads via short-lived signed URLs (5 min). Files are never served inline as HTML.

## 6. AI and agent safety

1. **Least privilege**: each agent has a fixed tool allowlist (AGENT_DESIGN.md §4–5). MVP registers no tools that act on the outside world.
2. **Approval gate**: consequential actions are classified deterministically and require an explicit human decision recorded in `approval_requests`; application goes through one function, `apply_approved()`.
3. **Prompt injection**: fetched pages, uploaded documents and user text are wrapped as untrusted data; agents cannot change their own tools/budget; outputs are schema-validated; research claims must cite fetched sources; all agent outputs are reviewed by the user before they count.
4. **Data minimization**: prompts include only the subject goal's context for the requesting user. No cross-user context, no secrets.
5. **SSRF**: `fetch_page` resolves DNS and blocks private, loopback, link-local and metadata IP ranges; only `http(s)`; 10 s timeout; 200 KB cap; no cookies forwarded.
6. **Cost abuse**: per-run budgets, per-user concurrency (3) and daily cost cap; rate limit on plan requests (10/hour/user).
7. **Sensitive domains**: system prompts instruct agents to avoid prescriptive medical/legal/financial advice and to add a "consult a professional" task when relevant.
8. **Provider data handling**: use API tiers that do not train on customer data; document in privacy policy.

## 7. Application security

- Server Actions validate input with Zod and authorize via the session; never accept `user_id` from the client.
- Next.js Server Actions include origin checks (CSRF protection); route handlers that accept POST check origin or signatures (Inngest uses its signing key).
- Content Security Policy with nonces; `X-Frame-Options: DENY`; `Referrer-Policy: strict-origin-when-cross-origin`.
- Markdown from AI rendered with a sanitizing renderer (no raw HTML), links `rel="noopener noreferrer nofollow"`.
- Rate limiting on auth-adjacent endpoints is provided by Supabase Auth; app-level limits for AI-triggering actions via a Postgres-backed token bucket.
- Dependency scanning (GitHub Dependabot) and `npm audit` in CI.

## 8. Audit logging

- `audit_logs` records: every state transition of goals/milestones/tasks/criteria, every approval decision, every agent run start/finish, every agent tool call (summary), every verification decision, data export and deletion requests.
- Append-only for users; retained for the life of the account; included in data export.

## 9. Privacy and data lifecycle

- Export: JSON of all user-owned rows + storage objects (PRD FR-PRF-5).
- Deletion: 7-day grace, then cascade delete of auth user (all rows via FK cascade) and storage objects by prefix; agent runs cancelled first.
- Logs: 30-day retention, no prompt contents in production logs.

## 10. Security acceptance checklist (MVP release gate)

- [ ] RLS tests green for every table; `anon` has no access.
- [ ] No service-role usage outside `server-only` job modules (lint rule).
- [ ] No secrets in client bundle (build check).
- [ ] Approval gate test: no consequential write path bypasses `apply_approved()`.
- [ ] SSRF test suite for `fetch_page`.
- [ ] Upload MIME and size tests.
- [ ] CSP and security headers verified in production.
