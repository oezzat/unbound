import { addEdge, findCycles, reachable, reverse, topoSort, type Edges } from "@/server/planning/graph";
import { Calendar, type Slot } from "./calendar";
import { inputHash, stableStringify } from "./hash";
import { MINUTE, endOfLocalDay, iso, localDate, parseInstant, zonedTime } from "./time";
import {
  schedulingConfigSchema,
  schedulingInputSchema,
  type GoalPlan,
  type Issue,
  type MilestonePlan,
  type Proposal,
  type Risk,
  type ScheduleResult,
  type ScheduledBlock,
  type SchedulingConfig,
  type SchedulingInput,
  type SchedulingInputDraft,
  type TaskInput,
  type TaskPlan,
  type Threat,
} from "./types";
import { computeAlternatives } from "./alternatives";

/**
 * The deterministic scheduling engine (docs/PRD.md §3.6, FR-SCH-1..6, FR-DEP-4,
 * FR-MIL-4). A pure function: no I/O, no clock, no randomness. AI never touches the
 * numbers; it may only explain them (explain.ts).
 *
 * Pipeline:
 *  1. Validate the input; build the dependency graph (subtasks roll up into parents);
 *     isolate cycles.
 *  2. Build the capacity calendar in the person's time zone.
 *  3. Backward pass: the latest finish of every task that still meets every locked
 *     deadline downstream (task deadlines, locked milestone dates, goal deadlines),
 *     measured in working time through the calendar.
 *  4. Forward pass: list scheduling. Repeatedly pick the eligible task (all
 *     predecessors placed) with the earliest latest-finish, then goal priority, task
 *     priority, milestone position and input order; run its agent phase in wall
 *     time, then book its human work into free capacity from when it is ready.
 *  5. Derive slack, critical paths, risks, recommended deadlines, milestone and goal
 *     status, threats, proposals and (for infeasible goals) alternatives.
 */

const TERMINAL = new Set(["done", "cancelled"]);

export interface ScheduleOptions {
  /** Compute alternatives for infeasible goals (re-runs the engine). Default true. */
  alternatives?: boolean;
}

interface Work {
  /** Human minutes still to book (after contingency, excluding pins). */
  place: number;
  /** Human minutes including pinned future work: what the task still needs of the person. */
  human: number;
  /** Agent wall-clock minutes still to run before the human part can start. */
  agent: number;
  rough: boolean;
  pins: Slot[];
}

export function schedule(raw: SchedulingInputDraft | SchedulingInput, options: ScheduleOptions = {}): ScheduleResult {
  const input = schedulingInputSchema.parse(raw);
  const cfg = schedulingConfigSchema.parse(input.config);
  const tz = input.timezone;
  const now = parseInstant(input.now);
  const issues: Issue[] = [];

  // ---------------------------------------------------------------------------
  // 1. Graph
  // ---------------------------------------------------------------------------
  const byId = new Map(input.tasks.map((t) => [t.id, t]));
  const order = new Map(input.tasks.map((t, i) => [t.id, i]));
  const live = input.tasks.filter((t) => t.status !== "cancelled");
  const children = new Map<string, string[]>();
  for (const t of live) if (t.parentId && byId.get(t.parentId)?.status !== "cancelled" && byId.has(t.parentId)) {
    children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
  }
  const isContainer = (id: string) => (children.get(id)?.length ?? 0) > 0;

  const edges: Edges = new Map();
  const unknown: string[] = [];
  const preds = (t: TaskInput) =>
    t.predecessors.filter((p) => {
      if (!byId.has(p)) {
        unknown.push(t.id);
        return false;
      }
      return byId.get(p)!.status !== "cancelled";
    });
  for (const t of live) {
    for (const p of preds(t)) addEdge(edges, p, t.id);
    const parent = t.parentId ? byId.get(t.parentId) : undefined;
    if (parent && parent.status !== "cancelled") {
      addEdge(edges, t.id, parent.id);
      // A subtask can't start before its parent's prerequisites are met.
      for (const p of parent.predecessors) if (byId.has(p) && byId.get(p)!.status !== "cancelled" && p !== t.id) addEdge(edges, p, t.id);
    }
  }
  if (unknown.length) {
    issues.push({ code: "unknown_predecessor", taskIds: [...new Set(unknown)].sort(), message: "Some dependencies point at tasks that don't exist; they were ignored." });
  }
  const nodes = live.map((t) => t.id);
  const excluded = new Set<string>();
  for (const cycle of findCycles(nodes, edges)) {
    const members = [...new Set(cycle)];
    for (const m of members) {
      excluded.add(m);
      for (const r of reachable(m, edges)) excluded.add(r);
    }
    issues.push({ code: "dependency_cycle", taskIds: members.sort(), message: "These tasks depend on each other in a loop, so they (and the work after them) can't be scheduled." });
  }
  const graphNodes = nodes.filter((n) => !excluded.has(n));
  const graphEdges: Edges = new Map();
  for (const [from, tos] of edges) if (!excluded.has(from)) for (const to of tos) if (!excluded.has(to)) addEdge(graphEdges, from, to);
  const topo = topoSort(graphNodes, graphEdges) ?? [];
  const predsOf = reverse(graphEdges);

  // ---------------------------------------------------------------------------
  // 2. Calendar and work
  // ---------------------------------------------------------------------------
  const pinsByTask = new Map<string, Slot[]>();
  const pinSlots: Slot[] = [];
  for (const p of input.pins) {
    const t = byId.get(p.taskId);
    if (!t || TERMINAL.has(t.status)) continue;
    const slot = { start: parseInstant(p.startsAt), end: parseInstant(p.endsAt) };
    if (slot.end <= slot.start) continue;
    pinsByTask.set(p.taskId, [...(pinsByTask.get(p.taskId) ?? []), slot]);
    pinSlots.push(slot);
  }
  const sortedPins = [...pinSlots].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sortedPins.length; i++) {
    if (sortedPins[i].start < sortedPins[i - 1].end) {
      const ids = input.pins.filter((p) => overlaps(p, sortedPins[i]) || overlaps(p, sortedPins[i - 1])).map((p) => p.taskId);
      issues.push({ code: "pin_conflict", taskIds: [...new Set(ids)].sort(), message: "Two pinned blocks overlap." });
    }
  }

  const cal = new Calendar(input.availability, {
    timezone: tz,
    now,
    horizonDays: cfg.horizonDays,
    granularityMinutes: cfg.granularityMinutes,
    pins: pinSlots,
  });
  if (!cal.hasAnyCapacity) {
    issues.push({ code: "no_availability", taskIds: [], message: "There is no available time to schedule work into. Add availability." });
  }

  const work = new Map<string, Work>();
  for (const t of live) work.set(t.id, workOf(t, cfg, now, pinsByTask.get(t.id) ?? [], isContainer(t.id)));

  // ---------------------------------------------------------------------------
  // 3. Backward pass: latest finish
  // ---------------------------------------------------------------------------
  const goalById = new Map(input.goals.map((g) => [g.id, g]));
  const milestoneById = new Map(input.milestones.map((m) => [m.id, m]));
  const hardDeadline = (t: TaskInput): number | null => {
    const c: number[] = [];
    if (t.dueLocked && t.dueAt) c.push(parseInstant(t.dueAt));
    const m = t.milestoneId ? milestoneById.get(t.milestoneId) : undefined;
    if (m?.locked && m.targetDate) c.push(endOfLocalDay(m.targetDate, tz));
    const g = t.goalId ? goalById.get(t.goalId) : undefined;
    if (g?.deadline) c.push(endOfLocalDay(g.deadline, tz));
    return c.length ? Math.min(...c) : null;
  };
  const latestFinish = new Map<string, number | null>();
  const latestStart = new Map<string, number | null>();
  for (const id of [...topo].reverse()) {
    const t = byId.get(id)!;
    if (t.status === "done") continue;
    let lf = hardDeadline(t);
    for (const s of graphEdges.get(id) ?? []) {
      const ls = latestStart.get(s);
      if (ls === null || ls === undefined) continue;
      const bound = ls - t.waitMinutes * MINUTE;
      lf = lf === null ? bound : Math.min(lf, bound);
    }
    latestFinish.set(id, lf);
    const w = work.get(id)!;
    latestStart.set(id, lf === null ? null : cal.retreat(lf, w.human) - w.agent * MINUTE);
  }

  // ---------------------------------------------------------------------------
  // 4. Forward pass: list scheduling
  // ---------------------------------------------------------------------------
  const plans: Record<string, TaskPlan> = {};
  const finish = new Map<string, number | null>();
  const start = new Map<string, number | null>();
  const ready = new Map<string, number>();
  const blocks: ScheduledBlock[] = [];
  const key = (id: string): (number | string)[] => {
    const t = byId.get(id)!;
    const g = t.goalId ? goalById.get(t.goalId) : undefined;
    const m = t.milestoneId ? milestoneById.get(t.milestoneId) : undefined;
    return [latestFinish.get(id) ?? Infinity, g?.priority ?? 3, t.priority, m?.position ?? Infinity, order.get(id)!];
  };
  const releaseOf = (id: string): number | null => {
    const t = byId.get(id)!;
    if (t.status === "done") return t.completedAt ? parseInstant(t.completedAt) + t.waitMinutes * MINUTE : -Infinity;
    const f = finish.get(id);
    return f === null || f === undefined ? null : f + t.waitMinutes * MINUTE;
  };

  const pending = new Set(topo);
  const indeg = new Map(topo.map((n) => [n, [...(predsOf.get(n) ?? [])].length]));
  const eligible: string[] = topo.filter((n) => indeg.get(n) === 0);
  while (eligible.length) {
    eligible.sort((a, b) => cmp(key(a), key(b)));
    const id = eligible.shift()!;
    pending.delete(id);
    placeTask(id);
    for (const s of graphEdges.get(id) ?? []) {
      indeg.set(s, indeg.get(s)! - 1);
      if (indeg.get(s) === 0) eligible.push(s);
    }
  }

  function placeTask(id: string) {
    const t = byId.get(id)!;
    const w = work.get(id)!;
    if (t.status === "done") {
      const done = t.completedAt ? parseInstant(t.completedAt) : null;
      finish.set(id, done);
      start.set(id, done);
      return;
    }
    let readyAt = Math.max(now, t.startAt ? parseInstant(t.startAt) : -Infinity);
    let blocked = false;
    for (const p of predsOf.get(id) ?? []) {
      const r = releaseOf(p);
      if (r === null) blocked = true;
      else readyAt = Math.max(readyAt, r);
    }
    ready.set(id, readyAt);
    if (blocked) {
      finish.set(id, null);
      start.set(id, null);
      return;
    }
    if (isContainer(id)) {
      const kids = (children.get(id) ?? []).filter((k) => !excluded.has(k));
      const fs = kids.map((k) => finish.get(k));
      const ss = kids.map((k) => start.get(k)).filter((x): x is number => typeof x === "number");
      finish.set(id, fs.some((f) => f === null || f === undefined) ? null : Math.max(readyAt, ...(fs as number[])));
      start.set(id, ss.length ? Math.min(...ss) : readyAt);
      return;
    }
    // Agent phase runs in wall-clock time and doesn't use the person's capacity.
    let humanReady = readyAt;
    if (w.agent > 0) {
      const agentStart = t.agentStartedAt ? parseInstant(t.agentStartedAt) : readyAt;
      humanReady = Math.max(now, agentStart + w.agent * MINUTE, readyAt);
    }
    for (const p of w.pins) {
      if (p.end > now && p.start < humanReady) {
        issues.push({ code: "pin_before_ready", taskIds: [id], message: `A pinned block for "${t.title}" starts before the task is ready.` });
        break;
      }
    }
    const booked = w.place > 0 ? cal.place(humanReady, w.place, { minBlock: cfg.minBlockMinutes, maxPerDay: cfg.maxTaskMinutesPerDay }) : [];
    const placed = booked.reduce((n, b) => n + (b.end - b.start) / MINUTE, 0);
    const blockType = t.executionOwner === "ai" ? "review" : "work";
    for (const b of booked) blocks.push({ taskId: id, startsAt: iso(b.start), endsAt: iso(b.end), date: localDate(b.start, tz), blockType, pinned: false });
    const futurePins = w.pins.filter((p) => p.end > now);
    for (const p of futurePins) blocks.push({ taskId: id, startsAt: iso(p.start), endsAt: iso(p.end), date: localDate(p.start, tz), blockType, pinned: true });
    const unplaced = Math.max(0, Math.round(w.place - placed));
    const all = [...booked, ...futurePins];
    const agentStart = w.agent > 0 ? (t.agentStartedAt ? parseInstant(t.agentStartedAt) : readyAt) : null;
    start.set(id, all.length ? Math.min(...all.map((b) => b.start), agentStart ?? Infinity) : (agentStart ?? humanReady));
    finish.set(id, unplaced > 0 ? null : Math.max(humanReady, ...all.map((b) => b.end)));
    plans[id] = basePlan(t, {
      readyAt,
      agentStartsAt: agentStart,
      agentFinishesAt: w.agent > 0 ? humanReady : null,
      scheduledMinutes: Math.round(placed + futurePins.reduce((n, p) => n + (p.end - Math.max(p.start, now)) / MINUTE, 0)),
      unscheduledMinutes: unplaced,
      rough: w.rough,
    });
  }

  const unplacedIds = Object.values(plans).filter((p) => p.unscheduledMinutes > 0).map((p) => p.taskId);
  if (unplacedIds.length) {
    issues.push({ code: "beyond_horizon", taskIds: unplacedIds.sort(), message: `Some work doesn't fit in the next ${cfg.horizonDays} days of available time.` });
  }

  // ---------------------------------------------------------------------------
  // 5. Derive plans, slack, risk, deadlines
  // ---------------------------------------------------------------------------
  const slackOf = (f: number | null, lf: number | null): number | null => {
    if (lf === null || f === null) return null;
    if (f <= lf) return cal.workingMinutesBetween(f, lf);
    return -Math.max(1, cal.workingMinutesBetween(lf, f));
  };
  const endOfDayMinute = (ms: number) => zonedTime(localDate(ms, tz), 23 * 60 + 59, tz);

  for (const t of input.tasks) {
    const id = t.id;
    if (t.status === "cancelled") {
      plans[id] = { ...emptyPlan(t), state: "cancelled" };
      continue;
    }
    if (t.status === "done") {
      plans[id] = { ...emptyPlan(t), state: "done", plannedFinish: t.completedAt, releasesAt: t.completedAt ? iso(parseInstant(t.completedAt) + t.waitMinutes * MINUTE) : null };
      continue;
    }
    if (excluded.has(id)) {
      plans[id] = { ...emptyPlan(t), state: "excluded" };
      continue;
    }
    const w = work.get(id)!;
    const f = finish.get(id) ?? null;
    const s = start.get(id) ?? null;
    const lf = latestFinish.get(id) ?? null;
    const plan = plans[id] ?? basePlan(t, { readyAt: ready.get(id) ?? null, agentStartsAt: null, agentFinishesAt: null, scheduledMinutes: 0, unscheduledMinutes: 0, rough: w.rough });
    const overdue = !!t.dueAt && parseInstant(t.dueAt) < now;
    const slack = slackOf(f, lf);
    const lockedMiss = t.dueLocked && !!t.dueAt && f !== null && f > parseInstant(t.dueAt);
    let risk: Risk;
    if (f === null || overdue || lockedMiss || (lf !== null && f > lf)) risk = "late";
    else if (slack !== null && slack < cfg.atRiskSlackMinutes) risk = "at_risk";
    else risk = "on_track";

    let recommended: number | null = null;
    if (t.dueLocked && t.dueAt) recommended = parseInstant(t.dueAt);
    else if (f !== null) {
      const cushion = Math.ceil(w.human * cfg.taskDeadlineBufferPct);
      const padded = cal.advance(f, cushion) ?? f;
      recommended = Math.max(endOfDayMinute(padded), f);
      // Never recommend a deadline later than downstream locked deadlines allow, when the plan meets them.
      if (lf !== null && f <= lf && recommended > lf) recommended = lf;
    }

    const container = isContainer(id);
    plans[id] = {
      ...plan,
      state: f === null ? "unschedulable" : !container && w.place === 0 && w.pins.length === 0 && w.agent > 0 ? "agent_only" : "scheduled",
      readyAt: ready.has(id) ? iso(ready.get(id)!) : null,
      plannedStart: s === null ? null : iso(s),
      plannedFinish: f === null ? null : iso(f),
      releasesAt: f === null ? null : iso(f + t.waitMinutes * MINUTE),
      latestFinish: lf === null ? null : iso(lf),
      recommendedDueAt: recommended === null ? null : iso(recommended),
      slackMinutes: slack,
      overdue,
      risk,
      blockedBy: [...(predsOf.get(id) ?? [])].filter((p) => byId.get(p)?.status !== "done" && !children.get(id)?.includes(p)).sort((a, b) => order.get(a)! - order.get(b)!),
    };
    if (container) {
      const kids = children.get(id) ?? [];
      plans[id].scheduledMinutes = kids.reduce((n, k) => n + (plans[k]?.scheduledMinutes ?? 0), 0);
      plans[id].unscheduledMinutes = kids.reduce((n, k) => n + (plans[k]?.unscheduledMinutes ?? 0), 0);
    }
  }

  // Critical path per goal (PRD FR-DEP-4): classic CPM through the calendar, without
  // contention between tasks. A contention-free forward pass gives each task its
  // earliest finish; the path walks back from the goal's latest earliest-finish along
  // the predecessor that released it last.
  const efFree = new Map<string, number>();
  const esFree = new Map<string, number>();
  const freeRelease = (p: string): number => {
    const t = byId.get(p)!;
    if (t.status === "done") return t.completedAt ? parseInstant(t.completedAt) + t.waitMinutes * MINUTE : -Infinity;
    return (efFree.get(p) ?? cal.horizonEnd) + t.waitMinutes * MINUTE;
  };
  for (const id of topo) {
    const t = byId.get(id)!;
    if (t.status === "done") continue;
    let r = Math.max(now, t.startAt ? parseInstant(t.startAt) : -Infinity);
    for (const p of predsOf.get(id) ?? []) r = Math.max(r, freeRelease(p));
    esFree.set(id, r);
    const w = work.get(id)!;
    const humanReady = w.agent > 0 ? Math.max(now, (t.agentStartedAt ? parseInstant(t.agentStartedAt) : r) + w.agent * MINUTE, r) : r;
    efFree.set(id, w.human > 0 ? (cal.advance(humanReady, w.human) ?? cal.horizonEnd) : humanReady);
  }
  const goalIds = [...new Set([...input.goals.map((g) => g.id), ...live.map((t) => t.goalId).filter((g): g is string => !!g)])];
  const criticalByGoal = new Map<string, string[]>();
  for (const gid of goalIds) {
    const open = live.filter((t) => t.goalId === gid && efFree.has(t.id));
    let cur = open.sort((a, b) => efFree.get(b.id)! - efFree.get(a.id)! || cmp(key(a.id), key(b.id)))[0]?.id;
    const chain: string[] = [];
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      chain.unshift(cur);
      const es = esFree.get(cur)!;
      const t = byId.get(cur)!;
      const floor = Math.max(now, t.startAt ? parseInstant(t.startAt) : -Infinity);
      const binding = [...(predsOf.get(cur) ?? [])]
        .filter((p) => efFree.has(p))
        .map((p) => ({ p, r: freeRelease(p) }))
        .filter((x) => x.r >= es && x.r > floor)
        .sort((a, b) => b.r - a.r || cmp(key(a.p), key(b.p)))[0];
      cur = binding?.p;
    }
    criticalByGoal.set(gid, chain.filter((id) => !isContainer(id)));
  }
  const critical = new Set([...criticalByGoal.values()].flat());
  for (const id of critical) if (plans[id]) plans[id].critical = true;

  // ---------------------------------------------------------------------------
  // Milestones
  // ---------------------------------------------------------------------------
  const proposals: Proposal[] = [];
  const milestones: MilestonePlan[] = [...input.milestones]
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    .map((m) => {
      const ts = live.filter((t) => t.milestoneId === m.id);
      const open = ts.filter((t) => t.status !== "done");
      const fs = open.map((t) => finish.get(t.id));
      const unknownFinish = open.some((t) => excluded.has(t.id)) || fs.some((f) => f === null || f === undefined);
      const doneAt = ts.map((t) => (t.completedAt ? parseInstant(t.completedAt) : null)).filter((x): x is number => x !== null);
      const plannedFinish = unknownFinish ? null : open.length ? Math.max(...(fs as number[])) : doneAt.length ? Math.max(...doneAt) : null;
      const goal = goalById.get(m.goalId);
      let recommendedTargetDate: string | null = null;
      if (plannedFinish !== null) {
        const work = open.reduce((n, t) => n + work_(t.id), 0);
        const padded = cal.advance(plannedFinish, Math.ceil(work * cfg.taskDeadlineBufferPct)) ?? plannedFinish;
        recommendedTargetDate = localDate(padded - 1, tz);
        const finishDate = localDate(plannedFinish - 1, tz);
        if (goal?.deadline && recommendedTargetDate > goal.deadline) recommendedTargetDate = finishDate > goal.deadline ? finishDate : goal.deadline;
      }
      let risk: Risk = "on_track";
      const target = m.targetDate;
      if (open.length === 0) risk = "on_track";
      else if (plannedFinish === null) risk = "late";
      else if (target) {
        const end = endOfLocalDay(target, tz);
        if (plannedFinish > end) risk = "late";
        else if (cal.workingMinutesBetween(plannedFinish, end) < cfg.atRiskSlackMinutes) risk = "at_risk";
      }
      if (m.locked && risk === "late" && open.length) {
        issues.push({ code: "locked_deadline_infeasible", taskIds: open.map((t) => t.id).sort(), message: `"${m.title}" can't be finished by its locked date ${m.targetDate}.` });
      }
      if (!m.locked && recommendedTargetDate && open.length) {
        if (target === null) proposals.push({ kind: "milestone_target_date", milestoneId: m.id, from: null, to: recommendedTargetDate, requiresApproval: false });
        else if (risk === "late" && recommendedTargetDate > target) proposals.push({ kind: "milestone_target_date", milestoneId: m.id, from: target, to: recommendedTargetDate, requiresApproval: true });
      }
      return { milestoneId: m.id, goalId: m.goalId, plannedFinish: plannedFinish === null ? null : iso(plannedFinish), targetDate: target, recommendedTargetDate, locked: m.locked, risk };
    });

  function work_(id: string): number {
    return work.get(id)?.human ?? 0;
  }

  // ---------------------------------------------------------------------------
  // Goals
  // ---------------------------------------------------------------------------
  const goals: GoalPlan[] = input.goals.map((g) => {
    const ts = live.filter((t) => t.goalId === g.id);
    const open = ts.filter((t) => t.status !== "done");
    const leaves = open.filter((t) => !isContainer(t.id));
    const remaining = leaves.reduce((n, t) => n + work_(t.id), 0);
    const unschedulable = open.some((t) => plans[t.id].state === "unschedulable" || plans[t.id].state === "excluded");
    const fs = open.map((t) => finish.get(t.id)).filter((f): f is number => typeof f === "number");
    const projected = unschedulable ? null : fs.length ? Math.max(...fs) : null;
    const deadlineEnd = g.deadline ? endOfLocalDay(g.deadline, tz) : null;
    const buffer = Math.max(cfg.minGoalBufferMinutes, Math.ceil(remaining * cfg.goalBufferPct));
    const bufferStart = deadlineEnd !== null ? cal.retreat(deadlineEnd, buffer) : null;

    let status: GoalPlan["status"];
    if (ts.length > 0 && open.length === 0) status = "done";
    else if (unschedulable || (deadlineEnd !== null && projected !== null && projected > deadlineEnd)) status = deadlineEnd === null ? "no_deadline" : "infeasible";
    else if (deadlineEnd === null) status = "no_deadline";
    else if (projected !== null && bufferStart !== null && projected > bufferStart) status = "at_risk";
    else status = "on_track";

    let shortfall = 0;
    if (deadlineEnd !== null && projected !== null && projected > deadlineEnd) shortfall = cal.workingMinutesBetween(deadlineEnd, projected) || Math.ceil((projected - deadlineEnd) / MINUTE);
    if (unschedulable) shortfall += open.reduce((n, t) => n + (plans[t.id].unscheduledMinutes ?? 0), 0);

    const threats: Threat[] = [];
    for (const t of leaves) {
      const p = plans[t.id];
      let reason: Threat["reason"] | null = null;
      if (p.state === "unschedulable" || p.state === "excluded") reason = "unschedulable";
      else if (p.overdue) reason = "overdue";
      else if (t.dueLocked && t.dueAt && p.plannedFinish && p.plannedFinish > iso(parseInstant(t.dueAt))) reason = "locked_deadline_missed";
      else if (p.risk === "late") reason = "late";
      else if (p.risk === "at_risk" && p.critical) reason = "low_slack";
      if (reason) threats.push({ taskId: t.id, reason, slackMinutes: p.slackMinutes, critical: p.critical });
    }
    threats.sort((a, b) => Number(b.critical) - Number(a.critical) || (a.slackMinutes ?? -Infinity) - (b.slackMinutes ?? -Infinity) || order.get(a.taskId)! - order.get(b.taskId)!);

    return {
      goalId: g.id,
      deadline: g.deadline,
      projectedFinish: projected === null ? null : iso(projected),
      bufferStartsAt: bufferStart === null ? null : iso(bufferStart),
      status,
      shortfallMinutes: shortfall,
      remainingMinutes: Math.round(remaining),
      criticalPath: criticalByGoal.get(g.id) ?? [],
      threats,
      alternatives: [],
    };
  });

  const result: ScheduleResult = {
    generatedAt: iso(now),
    timezone: tz,
    inputHash: inputHash(stableStringify(input)),
    blocks: blocks.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.taskId.localeCompare(b.taskId)),
    tasks: plans,
    milestones,
    goals,
    issues,
    proposals,
  };

  if (options.alternatives !== false) {
    for (const g of result.goals) {
      if (g.status === "infeasible" && g.deadline) g.alternatives = computeAlternatives(input, result, g.goalId);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function workOf(t: TaskInput, cfg: SchedulingConfig, now: number, pins: Slot[], container: boolean): Work {
  const futurePinMinutes = pins.reduce((n, p) => n + Math.max(0, (p.end - Math.max(p.start, now)) / MINUTE), 0);
  if (container || t.status === "done" || t.status === "cancelled") return { place: 0, human: 0, agent: 0, rough: false, pins };
  let rough = false;
  let estimate: number;
  if (t.executionOwner === "ai") estimate = t.humanMinutes ?? cfg.defaultReviewMinutes;
  else if (t.humanMinutes === null) {
    estimate = cfg.defaultEstimateMinutes;
    rough = true;
  } else estimate = t.humanMinutes;

  let remaining = 0;
  if (estimate > 0) {
    remaining = estimate - t.doneHumanMinutes;
    if (remaining <= 0) remaining = cfg.overrunMinutes;
  }
  const g = cfg.granularityMinutes;
  const padded = remaining > 0 ? Math.ceil((remaining * (1 + cfg.contingencyPct)) / g) * g : 0;
  const place = Math.max(0, padded - Math.round(futurePinMinutes));
  const agentPending = t.executionOwner !== "human" && !t.agentDone && t.status !== "awaiting_review";
  const agent = agentPending ? (t.aiMinutes ?? 0) : 0;
  return { place, human: place + futurePinMinutes, agent, rough, pins };
}

function basePlan(
  t: TaskInput,
  x: { readyAt: number | null; agentStartsAt: number | null; agentFinishesAt: number | null; scheduledMinutes: number; unscheduledMinutes: number; rough: boolean },
): TaskPlan {
  return {
    ...emptyPlan(t),
    readyAt: x.readyAt === null ? null : iso(x.readyAt),
    agentStartsAt: x.agentStartsAt === null ? null : iso(x.agentStartsAt),
    agentFinishesAt: x.agentFinishesAt === null ? null : iso(x.agentFinishesAt),
    scheduledMinutes: x.scheduledMinutes,
    unscheduledMinutes: x.unscheduledMinutes,
    roughEstimate: x.rough,
  };
}

function emptyPlan(t: TaskInput): TaskPlan {
  return {
    taskId: t.id,
    state: "scheduled",
    readyAt: null,
    agentStartsAt: null,
    agentFinishesAt: null,
    plannedStart: null,
    plannedFinish: null,
    releasesAt: null,
    latestFinish: null,
    recommendedDueAt: t.dueLocked ? t.dueAt : null,
    dueLocked: t.dueLocked,
    slackMinutes: null,
    critical: false,
    overdue: false,
    risk: null,
    scheduledMinutes: 0,
    unscheduledMinutes: 0,
    blockedBy: [],
    roughEstimate: false,
  };
}

function cmp(a: (number | string)[], b: (number | string)[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (typeof a[i] === "number" && typeof b[i] === "number") return (a[i] as number) - (b[i] as number);
    return String(a[i]).localeCompare(String(b[i]));
  }
  return 0;
}

function overlaps(p: { startsAt: string; endsAt: string }, s: Slot): boolean {
  return parseInstant(p.startsAt) < s.end && parseInstant(p.endsAt) > s.start;
}

