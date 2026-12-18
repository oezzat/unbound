import { schedule } from "./engine";
import { schedulingInputSchema, type Availability, type GoalStatus, type Risk, type ScheduleResult, type SchedulingInput, type SchedulingInputDraft } from "./types";

/**
 * Recalculating the remaining plan when something happens. The engine is a pure
 * function of the whole state, so a recalculation is: apply the change to the input,
 * schedule again, and describe what moved. Committed goal deadlines are inputs and
 * are never rewritten here; if a goal no longer fits, the result says so and carries
 * alternatives for the person to choose from.
 */

export type ScheduleChange =
  | { type: "time_passed"; now: string }
  | { type: "task_completed"; taskId: string; at: string }
  | { type: "task_started"; taskId: string; at: string }
  | { type: "task_cancelled"; taskId: string }
  | { type: "work_logged"; taskId: string; minutes: number }
  | { type: "estimate_changed"; taskId: string; humanMinutes?: number | null; aiMinutes?: number | null }
  | { type: "agent_finished"; taskId: string }
  | { type: "availability_changed"; availability: Partial<Availability> }
  | { type: "pin_block"; taskId: string; startsAt: string; endsAt: string; blockType?: "work" | "review" }
  | { type: "unpin_block"; taskId: string; startsAt: string }
  | { type: "lock_due"; taskId: string; dueAt: string }
  | { type: "unlock_due"; taskId: string }
  | { type: "defer_task"; taskId: string; until: string | null }
  | { type: "lock_milestone"; milestoneId: string; targetDate: string }
  | { type: "unlock_milestone"; milestoneId: string };

function updateTask(input: SchedulingInput, id: string, patch: (t: SchedulingInput["tasks"][number]) => Partial<SchedulingInput["tasks"][number]>): SchedulingInput {
  if (!input.tasks.some((t) => t.id === id)) throw new RangeError(`Unknown task ${id}`);
  return { ...input, tasks: input.tasks.map((t) => (t.id === id ? { ...t, ...patch(t) } : t)) };
}

/** Apply one change to a scheduling input. Pure: returns a new input. */
export function applyChange(input: SchedulingInput, change: ScheduleChange): SchedulingInput {
  switch (change.type) {
    case "time_passed":
      return { ...input, now: change.now };
    case "task_completed":
      return updateTask(input, change.taskId, () => ({ status: "done", completedAt: change.at, agentDone: true }));
    case "task_started":
      return updateTask(input, change.taskId, (t) => ({
        status: "in_progress",
        agentStartedAt: t.executionOwner !== "human" && !t.agentDone ? change.at : t.agentStartedAt,
      }));
    case "task_cancelled":
      return {
        ...updateTask(input, change.taskId, () => ({ status: "cancelled" })),
      };
    case "work_logged":
      return updateTask(input, change.taskId, (t) => ({ doneHumanMinutes: t.doneHumanMinutes + Math.max(0, Math.round(change.minutes)) }));
    case "estimate_changed":
      return updateTask(input, change.taskId, (t) => ({
        humanMinutes: change.humanMinutes === undefined ? t.humanMinutes : change.humanMinutes,
        aiMinutes: change.aiMinutes === undefined ? t.aiMinutes : change.aiMinutes,
      }));
    case "agent_finished":
      return updateTask(input, change.taskId, () => ({ agentDone: true }));
    case "availability_changed":
      return { ...input, availability: { ...input.availability, ...change.availability } };
    case "pin_block":
      return { ...input, pins: [...input.pins, { taskId: change.taskId, startsAt: change.startsAt, endsAt: change.endsAt, blockType: change.blockType ?? "work" }] };
    case "unpin_block":
      return { ...input, pins: input.pins.filter((p) => !(p.taskId === change.taskId && p.startsAt === change.startsAt)) };
    case "lock_due":
      return updateTask(input, change.taskId, () => ({ dueAt: change.dueAt, dueLocked: true }));
    case "unlock_due":
      return updateTask(input, change.taskId, () => ({ dueLocked: false }));
    case "defer_task":
      return updateTask(input, change.taskId, () => ({ startAt: change.until }));
    case "lock_milestone":
      return { ...input, milestones: input.milestones.map((m) => (m.id === change.milestoneId ? { ...m, targetDate: change.targetDate, locked: true } : m)) };
    case "unlock_milestone":
      return { ...input, milestones: input.milestones.map((m) => (m.id === change.milestoneId ? { ...m, locked: false } : m)) };
  }
}

export interface ScheduleDiff {
  /** Tasks whose planned finish moved. Positive deltaMinutes = later. */
  moved: { taskId: string; from: string | null; to: string | null; deltaMinutes: number | null }[];
  /** Unlocked task deadlines the engine now recommends differently. */
  deadlineChanges: { taskId: string; from: string | null; to: string | null }[];
  riskChanges: { taskId: string; from: Risk | null; to: Risk | null }[];
  milestoneRiskChanges: { milestoneId: string; from: Risk | null; to: Risk }[];
  goalStatusChanges: { goalId: string; from: GoalStatus | null; to: GoalStatus }[];
  /** Tasks that threaten a goal now but didn't before. */
  newThreats: { goalId: string; taskId: string }[];
}

export function diffResults(prev: ScheduleResult | null, next: ScheduleResult): ScheduleDiff {
  const diff: ScheduleDiff = { moved: [], deadlineChanges: [], riskChanges: [], milestoneRiskChanges: [], goalStatusChanges: [], newThreats: [] };
  for (const [id, n] of Object.entries(next.tasks).sort(([a], [b]) => a.localeCompare(b))) {
    const p = prev?.tasks[id];
    if (!p) continue;
    if (p.plannedFinish !== n.plannedFinish) {
      const delta = p.plannedFinish && n.plannedFinish ? Math.round((Date.parse(n.plannedFinish) - Date.parse(p.plannedFinish)) / 60_000) : null;
      diff.moved.push({ taskId: id, from: p.plannedFinish, to: n.plannedFinish, deltaMinutes: delta });
    }
    if (!n.dueLocked && p.recommendedDueAt !== n.recommendedDueAt) diff.deadlineChanges.push({ taskId: id, from: p.recommendedDueAt, to: n.recommendedDueAt });
    if (p.risk !== n.risk) diff.riskChanges.push({ taskId: id, from: p.risk, to: n.risk });
  }
  for (const m of next.milestones) {
    const p = prev?.milestones.find((x) => x.milestoneId === m.milestoneId);
    if (!p || p.risk !== m.risk) diff.milestoneRiskChanges.push({ milestoneId: m.milestoneId, from: p?.risk ?? null, to: m.risk });
  }
  for (const g of next.goals) {
    const p = prev?.goals.find((x) => x.goalId === g.goalId);
    if (!p || p.status !== g.status) diff.goalStatusChanges.push({ goalId: g.goalId, from: p?.status ?? null, to: g.status });
    const before = new Set(p?.threats.map((t) => t.taskId) ?? []);
    for (const t of g.threats) if (!before.has(t.taskId)) diff.newThreats.push({ goalId: g.goalId, taskId: t.taskId });
  }
  return diff;
}

export interface Recalculation {
  input: SchedulingInput;
  result: ScheduleResult;
  diff: ScheduleDiff;
}

/** Apply changes in order, reschedule the remaining plan, and report what moved. */
export function recalculate(previous: ScheduleResult | null, input: SchedulingInput | SchedulingInputDraft, changes: ScheduleChange[]): Recalculation {
  let next = schedulingInputSchema.parse(input);
  for (const c of changes) next = applyChange(next, c);
  const result = schedule(next);
  // Defence in depth: committed deadlines are never altered by a recalculation.
  for (const g of result.goals) {
    const original = next.goals.find((x) => x.id === g.goalId);
    if (original && original.deadline !== g.deadline) throw new Error("Scheduling must never change a committed goal deadline.");
  }
  return { input: next, result, diff: diffResults(previous, result) };
}
