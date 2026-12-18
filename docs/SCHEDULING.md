# UNBOUND — Scheduling engine

Status: v1 · Last updated: 2026-12-18

Related: [PRD.md](PRD.md) §3.6 · [ARCHITECTURE.md](ARCHITECTURE.md) §3, §7.1 · [DATA_MODEL.md](DATA_MODEL.md) §3.5

Code: `src/server/scheduling/` · Tests: `tests/unit/scheduling/`, `tests/db/scheduling.test.ts`

## 1. Principles

- **Deterministic.** `schedule(input) → result` is a pure function. It reads no clock (`now` is an input), does no I/O and uses no randomness. The same input always gives the same result (tested, including on random plans).
- **AI explains, code decides.** Every date, duration, risk and alternative comes from the engine. The model only rewords a fixed set of facts (`explain.ts`); its text is rejected if it cites a task or a number that isn't in those facts, and a deterministic explanation is used instead.
- **Committed deadlines never move silently.** A goal's `target_date` is an input. The engine reports a goal that no longer fits as `infeasible` with alternatives; nothing in scheduling writes `goals.target_date`. A milestone date that is already set is changed only through an approval (proposal with `requiresApproval: true`); an empty, unlocked milestone date is filled in.

## 2. What it considers

| Input | How |
|---|---|
| Goal deadline | End of the deadline's local day is a hard constraint on every task of the goal (backward pass). A buffer (15% of remaining work, at least 1 h, configurable) is kept before it; eating into it makes the goal `at_risk`. |
| Task dependencies | Finish-to-start DAG. Subtasks roll up into their parent and inherit its prerequisites. Cycles are isolated and reported, with everything after them. |
| Estimated effort | `estimated_human_minutes` minus work already done (finished blocks), plus contingency (10%). Missing estimate → 30 min, flagged rough. In-progress work over its estimate gets 15 more minutes. |
| User availability | Weekly windows (or working hours on working days when there are none), plus `extra` exceptions, minus `unavailable` exceptions. |
| Working hours | Fallback windows; onboarding creates windows from them. |
| Existing commitments | `availability_exceptions` of kind `commitment`: time that's taken but not a day off. |
| Task priority | Tie-break after the latest-finish deadline and goal priority. |
| AI execution time | `ai`/`collaborative` work runs its agent phase in wall-clock time from when the task is ready (or from when the agent started) and doesn't use the person's capacity; the review block (`ai`) or the human part (`collaborative`) is placed after it. |
| External waiting periods | `tasks.wait_minutes`: after a task finishes, successors wait this long (e.g. for a reply). |
| Scheduling buffers | Contingency on estimates; daily load cap (default 80%); an even share of the weekly budget per day; per-task daily maximum (4 h); goal buffer; deadline cushion (25% of a task's work) before a recommended task deadline. |

## 3. Algorithm

1. **Calendar.** One entry per local day over the horizon (365 days), in the person's IANA zone. Wall times are converted with `Intl` (DST gaps map forward, overlaps to the earlier instant). Each day has free slots and a cap = free minutes × load % and ≤ weekly budget ÷ available days a week. Pins are removed from free time and counted against the caps.
2. **Backward pass (latest finish).** In reverse topological order: `LF(t) = min(locked task due, locked milestone date, goal deadline, min over successors (LS(s) − wait(t)))`, where `LS(s)` walks back through the calendar by `s`'s human work, then subtracts its agent time. This is the latest a task can finish and still meet every locked deadline downstream.
3. **Forward pass (placement).** List scheduling: repeatedly take the eligible task (all predecessors placed) with the earliest LF, then goal priority, task priority, milestone position and input order. It's ready at `max(now, start_at, predecessors' finish + wait)`; its agent phase runs; its human minutes are booked into the earliest free capacity, in blocks of at least 20 min.
4. **Derived results.** Slack = working minutes between planned finish and LF (negative = late). Critical path per goal = contention-free CPM through the calendar: the chain of dependencies that sets the earliest possible finish. Risks, recommended deadlines (end of the day of finish + cushion, never later than LF when the plan meets it; a locked deadline is kept as is), milestone risk and proposals, goal status, shortfall and threats.
5. **Alternatives** (infeasible goals only), each verified by re-running the engine on a changed copy: **more time** (smallest of 0.5–20 h a week that fits, or "windows are full"), **less scope** (drop the least important unstarted leaf work, never the last task of a milestone, never priority 1–2 or locked work), **later deadline** (earliest date that fits with the buffer). None is applied.

## 4. Recalculation

`recalculate(previous, input, changes)` applies changes (`time_passed`, `task_completed`, `task_started`, `work_logged`, `estimate_changed`, `agent_finished`, `availability_changed`, `pin_block`/`unpin_block`, `lock_due`/`unlock_due`, `defer_task`, `lock_milestone`/`unlock_milestone`, `task_cancelled`), re-runs the engine and returns a diff (tasks moved, deadlines changed, risk and goal-status changes, new threats). It throws if a goal deadline in the result ever differs from the input.

In production the same happens through the `reschedule-user` job: any change sends `schedule/requested` (debounced 5 s, one run at a time per user), and an hourly cron reschedules users just past local midnight so overdue work and missed blocks are picked up. `runSchedule` loads state, runs the engine, writes one `schedule_runs` row and applies it atomically with `apply_schedule_run()`: replace future unpinned planned blocks, update unlocked task due dates, `ready ⇄ scheduled`, milestone risk and empty unlocked milestone dates. It notifies once per day per newly at-risk milestone or newly infeasible goal.

## 5. Manual overrides

| Override | Storage | Effect |
|---|---|---|
| Pin a block | `task_schedules.pinned` | Fixed; counts as the task's work and against capacity. A pin before the task is ready is reported, not moved. |
| Lock a task deadline | `tasks.due_locked` | Hard constraint; never rewritten. |
| Lock a milestone date | `milestones.target_date_locked` | Hard constraint; no proposals. |
| Defer a task | `tasks.start_at` (+ `deferral_count`) | Not placed before then. |

Server actions: `pinBlockAction`, `unpinBlockAction`, `setTaskDeadlineAction`, `setMilestoneDateAction`, `deferTaskAction`, `rescheduleNowAction` (`src/server/scheduling/actions.ts`).

## 6. Daily action list

`dailyActionList(result, input, date?)` returns the day's blocks in order with a reason (overdue, critical, due soon, review, pinned), the day's capacity and planned minutes (always within the cap unless pins overfill it), agent work landing that day, and overdue tasks that got no time today.

## 7. Limits (v1)

- One person's capacity; no parallel human work.
- Milestone date changes that need approval are reported in the run (`proposals`) but no `approval_request` is created yet.
- The UI does not yet show alternatives, explanations or override controls; the data is in `schedule_runs.report` / `explanations`.
- Energy windows (focus/light) are not used yet.
