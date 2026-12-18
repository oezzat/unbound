import { schedule } from "./engine";
import { addDays, daysBetween, endOfLocalDay, localDate, parseClock, parseInstant } from "./time";
import type { Alternative, ScheduleResult, SchedulingInput } from "./types";

/**
 * Ways to make an infeasible goal fit, each verified by re-running the engine on a
 * changed copy of the input. Nothing here is applied: the person chooses, and a
 * changed goal deadline always goes through an approval (docs/ARCHITECTURE.md §6.3).
 */

/** Extra minutes a week tried for "increase available time", smallest first. */
export const EXTRA_TIME_LEVELS = [30, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 900, 1200] as const;
const MAX_SCOPE_DROPS = 8;

const fits = (r: ScheduleResult, goalId: string) => {
  const g = r.goals.find((x) => x.goalId === goalId);
  return !!g && (g.status === "on_track" || g.status === "at_risk");
};
const rerun = (input: SchedulingInput) => schedule(input, { alternatives: false });

export function computeAlternatives(input: SchedulingInput, base: ScheduleResult, goalId: string): Alternative[] {
  const out: Alternative[] = [];
  const time = increaseTime(input, goalId);
  if (time) out.push(time);
  const scope = reduceScope(input, base, goalId);
  if (scope) out.push(scope);
  const extend = extendDeadline(input, base, goalId);
  if (extend) out.push(extend);
  return out;
}

/**
 * More time a week: raises the weekly budget and lengthens each available day by an
 * even share (so it helps whether the budget or the windows are the limit).
 */
export function withExtraTime(input: SchedulingInput, extraPerWeek: number): SchedulingInput {
  const a = input.availability;
  const windows = a.windows.length
    ? a.windows
    : a.workingHours
      ? a.workingDays.map((d) => ({ dayOfWeek: d, ...a.workingHours! }))
      : [];
  const days = [...new Set(windows.map((w) => w.dayOfWeek))].sort();
  const perDay = days.length ? Math.ceil(extraPerWeek / days.length / ((a.maxDailyLoadPct || 100) / 100)) : 0;
  const extended = [...windows];
  for (const d of days) {
    const last = Math.max(...windows.filter((w) => w.dayOfWeek === d).map((w) => parseClock(w.end)));
    const end = Math.min(24 * 60, last + perDay);
    if (end > last) extended.push({ dayOfWeek: d, start: clock(last), end: clock(end) });
  }
  return {
    ...input,
    availability: {
      ...a,
      windows: extended,
      weeklyMinutes: a.weeklyMinutes === null ? null : Math.min(10_080, a.weeklyMinutes + extraPerWeek),
    },
  };
}

function increaseTime(input: SchedulingInput, goalId: string): Alternative | null {
  const levels = EXTRA_TIME_LEVELS;
  if (!fits(rerun(withExtraTime(input, levels[levels.length - 1])), goalId)) {
    return { kind: "increase_time_unavailable", reason: "availability_windows_full", feasible: false };
  }
  // Binary search for the smallest level that fits.
  let lo = 0;
  let hi = levels.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fits(rerun(withExtraTime(input, levels[mid])), goalId)) hi = mid;
    else lo = mid + 1;
  }
  const r = rerun(withExtraTime(input, levels[lo]));
  const g = r.goals.find((x) => x.goalId === goalId)!;
  return { kind: "increase_time", extraMinutesPerWeek: levels[lo], projectedFinish: g.projectedFinish!, feasible: true };
}

/**
 * Drop the least important work first: open, unstarted tasks of this goal with
 * priority 3–5 and no locked deadline, nothing else depending on them, and never the
 * last open task of a milestone. One at a time until the goal fits.
 */
function reduceScope(input: SchedulingInput, base: ScheduleResult, goalId: string): Alternative | null {
  const dropped: string[] = [];
  let current = input;
  for (let i = 0; i < MAX_SCOPE_DROPS; i++) {
    const open = current.tasks.filter((t) => t.goalId === goalId && !["done", "cancelled"].includes(t.status));
    const hasChildren = new Set(open.map((t) => t.parentId).filter(Boolean));
    const depended = new Set(open.flatMap((t) => t.predecessors));
    const perMilestone = new Map<string, number>();
    for (const t of open) if (t.milestoneId) perMilestone.set(t.milestoneId, (perMilestone.get(t.milestoneId) ?? 0) + 1);
    const candidates = open
      .filter(
        (t) =>
          ["draft", "ready", "scheduled"].includes(t.status) &&
          t.priority >= 3 &&
          !t.dueLocked &&
          !hasChildren.has(t.id) &&
          !depended.has(t.id) &&
          (!t.milestoneId || (perMilestone.get(t.milestoneId) ?? 0) > 1),
      )
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          (base.tasks[b.id]?.scheduledMinutes ?? 0) - (base.tasks[a.id]?.scheduledMinutes ?? 0) ||
          a.id.localeCompare(b.id),
      );
    const pick = candidates[0];
    if (!pick) return null;
    dropped.push(pick.id);
    current = { ...current, tasks: current.tasks.map((t) => (t.id === pick.id ? { ...t, status: "cancelled" as const } : t)) };
    const r = rerun(current);
    if (fits(r, goalId)) {
      const g = r.goals.find((x) => x.goalId === goalId)!;
      const saved = dropped.reduce((n, id) => n + (base.tasks[id]?.scheduledMinutes ?? 0) + (base.tasks[id]?.unscheduledMinutes ?? 0), 0);
      return { kind: "reduce_scope", dropTaskIds: dropped, savedMinutes: saved, projectedFinish: g.projectedFinish!, feasible: true };
    }
  }
  return null;
}

/** The earliest deadline that fits the current plan with its buffer, verified by a re-run. */
function extendDeadline(input: SchedulingInput, base: ScheduleResult, goalId: string): Alternative | null {
  const g = base.goals.find((x) => x.goalId === goalId)!;
  if (!g.deadline || !g.projectedFinish) return null;
  const tz = input.timezone;
  // Start from the projected finish, then add a day at a time until the buffer fits (max 6 weeks).
  let candidate = localDate(parseInstant(g.projectedFinish) - 1, tz);
  if (candidate <= g.deadline) candidate = addDays(g.deadline, 1);
  for (let i = 0; i < 42; i++) {
    const r = rerun({ ...input, goals: input.goals.map((x) => (x.id === goalId ? { ...x, deadline: candidate } : x)) });
    const rg = r.goals.find((x) => x.goalId === goalId)!;
    if (rg.status === "on_track" || (rg.status === "at_risk" && i === 41)) {
      return { kind: "extend_deadline", newDeadline: candidate, extraDays: daysBetween(g.deadline, candidate), feasible: true };
    }
    if (rg.status === "infeasible" && rg.projectedFinish && parseInstant(rg.projectedFinish) > endOfLocalDay(candidate, tz)) {
      candidate = localDate(parseInstant(rg.projectedFinish) - 1, tz);
      continue;
    }
    candidate = addDays(candidate, 1);
  }
  return null;
}

function clock(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
