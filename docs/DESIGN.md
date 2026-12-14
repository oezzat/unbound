# UNBOUND — Interface design

Status: v0.1 · Last updated: 2026-12-14

Related: [PRD.md](PRD.md) · [ARCHITECTURE.md](ARCHITECTURE.md)

## 1. Principles

| Principle | What it means on screen |
|---|---|
| One question at the center | "What do you want to accomplish?" opens Today and the Assistant. Everything starts from the user's own words. |
| One next thing | Today leads with a single Next Best Action, then a short "Then" list. Not a dashboard. |
| Always know who has the ball | Every piece of work shows one of five states, with an icon and a label (never color alone). |
| Nothing changes behind your back | Decisions live in a persistent inbox. Every proposal says what changes and why, and that nothing happens until the user decides. |
| Show less, reveal on request | Plans fold by checkpoint; only the current one is open. Reports, sources, agent steps and context sit behind disclosures. |
| Plain words | "Checkpoint", "Done when", "Starts after", "Your move". No project-management jargon. |
| Progress means outcomes | Progress bars count confirmed outcomes, never ticked tasks (PRD §1.3). No decorative charts. |

## 2. The five work states

| State | Label | Icon | Token | Derived from |
|---|---|---|---|---|
| `you` | Your move | ○ ring | `--state-you` | Human or collaborative work that is actionable |
| `ai` | UNBOUND is on it | ✦ sparkles (pulses while running) | `--state-ai` | `execution_owner = ai`, or an agent run is queued/running |
| `approval` | Needs your decision | signature | `--state-approval` | `pending_approval_id` set, or `awaiting_review` |
| `blocked` | Blocked | lock | `--state-blocked` | `task_readiness.is_blocked` |
| `done` | Done | ✓ circle | `--state-done` | `done` or `cancelled` |

Precedence: done > decision > blocked > AI > you. The pure function is `deriveWorkState()` in `src/lib/work-state.ts`.

## 3. Screens

| Route | Screen | Holds |
|---|---|---|
| `/today` | Today | Composer, Next up, decisions banner, Then, Coming up this week, From UNBOUND |
| `/goals` | Goals | In progress, Being shaped, Paused, Achieved (folded); outcome progress and next checkpoint per goal |
| `/goals/[id]` | Goal workspace | Decisions for this goal, "You'll know it's done when", Next steps, the plan as a checkpoint timeline with state filters, AI activity |
| `/tasks/[id]` | Task workspace | Status sentence and actions, facts, Done when, Order (starts after / unlocks), Research (question, report, sources), Resources, Steps, Context, What UNBOUND did |
| `/assistant` | AI assistant | Conversations, thread, reply; work handed to UNBOUND (working, needs attention, finished) |
| `/timeline` | Timeline | Week agenda by day (scheduled blocks and deadlines), checkpoints ahead, work waiting on earlier work, work not on this week's plan |
| `/approvals` | Decisions | The full inbox page |

The decision inbox is persistent: a right rail on wide screens (≥1280 px), a sheet from the sidebar or the phone top bar elsewhere, with its count always visible.

## 4. Layout and responsiveness

- Phone: top bar (wordmark, decisions, theme, settings) and a bottom tab bar (Today, Goals, Assistant, Timeline).
- Tablet and up: left sidebar. Wide: sidebar, content, decision rail.
- Content column max 48 rem for reading comfort.

## 5. States every screen handles

- Loading: `loading.tsx` per route renders a quiet skeleton with a single screen-reader announcement.
- Empty: each list has its own empty message that says what will appear and how.
- Error: `error.tsx` keeps the shell and navigation, explains calmly and offers "Try again". The shell survives a failed inbox read and says so rather than showing "all clear". Action errors appear inline (`role="alert"`) and keep the user's typed text.

## 6. Accessibility

Skip link; landmarks and labelled sections; `aria-current` on navigation; visible focus rings; native `<details>` for disclosure; state icons paired with text and screen-reader labels; progress bars with `aria-valuetext`; external links announced; reduced-motion respected; light and dark themes follow the system by default, with a manual toggle and no flash on load.

## 7. Not yet wired (by roadmap)

- Approving or declining approval requests needs `apply_approved()` (M3). The buttons are present and disabled with an explanation; reviews of AI work (accept / send back) already work through `transition_task`.
- The assistant does not reply until the LLM connection lands (M3). Messages are saved and the screen says so.
- Next Best Action uses an interim deterministic ranking (`rankNextActions`) until the M4 scheduler supplies slack and critical-path data.

## 8. Previewing locally

`UNBOUND_PREVIEW=1 pnpm dev` renders every screen with sample data and no sign-in. A banner marks it and switches between sample data, a new (empty) account and a failing data source. It requires `APP_ENV` development or test and `next dev`; production builds can never enter it, and every write is refused.
