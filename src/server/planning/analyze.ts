import { addDays, daysBetween } from "@/server/intake/review";
import { addEdge, findCycles, reachable, reverse, topoSort, type Edges } from "./graph";
import type { Plan, PlanTask, PlanningInput } from "./schema";

/**
 * Deterministic analysis of a plan: dependency graph, critical path, parallel work,
 * recommended order and the projected finish. Pure; no I/O and no model calls.
 */

/** Hours a week assumed when the person hasn't said (same default as goal capture). */
export const DEFAULT_HOURS_PER_WEEK = 5;

/** Node id for an outline milestone, which stands in for its future tasks. */
export const outlineNode = (milestoneKey: string) => `@${milestoneKey}`;
const isOutlineNode = (id: string) => id.startsWith("@");

export interface PlanGraph {
  nodes: string[];
  /** a → b: a must finish before b starts. Includes subtask and outline structure. */
  edges: Edges;
  /** Calendar days each node takes. */
  durationDays: Map<string, number>;
  children: Map<string, string[]>;
}

export function hoursPerWeek(input: Pick<PlanningInput, "context">): number {
  return input.context.hoursPerWeek && input.context.hoursPerWeek > 0 ? input.context.hoursPerWeek : DEFAULT_HOURS_PER_WEEK;
}

/** Total minutes of the person's focused work a task needs (all occurrences). */
export function humanWorkMinutes(t: PlanTask): number {
  return t.effort.humanMinutes * (t.repeat?.count ?? 1);
}

export function childrenOf(plan: Plan): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const t of plan.tasks) {
    if (t.parentKey) children.set(t.parentKey, [...(children.get(t.parentKey) ?? []), t.key]);
  }
  return children;
}

/** Leaf tasks carry work; a task with subtasks is a container whose work is its subtasks'. */
export function isLeaf(plan: Plan, key: string, children = childrenOf(plan)): boolean {
  return !(children.get(key)?.length);
}

export function buildGraph(plan: Plan, input: Pick<PlanningInput, "context">): PlanGraph {
  const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
  const children = childrenOf(plan);
  const edges: Edges = new Map();
  const nodes: string[] = [];
  const durationDays = new Map<string, number>();
  const dailyMinutes = (hoursPerWeek(input) * 60) / 7;

  const active = plan.tasks.filter((t) => t.progress !== "cancelled");
  for (const t of active) {
    nodes.push(t.key);
    const container = (children.get(t.key)?.length ?? 0) > 0;
    let d = 0;
    if (!container && t.progress !== "done") {
      const workDays = humanWorkMinutes(t) / dailyMinutes;
      const cadenceDays = t.repeat ? (t.repeat.count / t.repeat.perWeek) * 7 : 0;
      d = Math.max(workDays, cadenceDays) + t.effort.aiMinutes / 1440 + t.effort.waitDays;
    }
    durationDays.set(t.key, d);
    for (const p of t.prerequisites) if (byKey.has(p) && byKey.get(p)!.progress !== "cancelled") addEdge(edges, p, t.key);
    if (t.parentKey && byKey.has(t.parentKey)) {
      addEdge(edges, t.key, t.parentKey);
      // A subtask can't start before its parent's prerequisites are met.
      for (const p of byKey.get(t.parentKey)!.prerequisites) if (byKey.has(p) && p !== t.key) addEdge(edges, p, t.key);
    }
  }

  // Outline milestones stand in for work not yet planned: after everything before them,
  // before everything after them.
  const earlier: string[] = [];
  let lastOutline: string | null = null;
  for (const m of plan.milestones) {
    const inMilestone = active.filter((t) => t.milestoneKey === m.key).map((t) => t.key);
    if (m.detail === "outline") {
      const id = outlineNode(m.key);
      nodes.push(id);
      const mid = m.outline ? (m.outline.estimatedHoursLow + m.outline.estimatedHoursHigh) / 2 : 0;
      durationDays.set(id, (mid * 60) / dailyMinutes);
      for (const p of earlier) addEdge(edges, p, id);
      lastOutline = id;
      earlier.push(id);
    }
    // Work in or after an outline milestone waits for it.
    if (lastOutline) for (const k of inMilestone) addEdge(edges, lastOutline, k);
    earlier.push(...inMilestone);
  }
  return { nodes, edges, durationDays, children };
}

export interface CriticalPathResult {
  /** Longest chain through the plan, in order, leaf tasks and outline milestones only. */
  path: string[];
  /** Calendar days the chain takes at the person's weekly hours. */
  days: number;
  earliestStartDays: Map<string, number>;
  slackDays: Map<string, number>;
}

/** Classic CPM forward/backward pass. Returns null when the graph has a cycle. */
export function criticalPath(g: PlanGraph): CriticalPathResult | null {
  const order = topoSort(g.nodes, g.edges);
  if (!order) return null;
  const preds = reverse(g.edges);
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const n of order) {
    const start = Math.max(0, ...[...(preds.get(n) ?? [])].map((p) => ef.get(p) ?? 0));
    es.set(n, start);
    ef.set(n, start + (g.durationDays.get(n) ?? 0));
  }
  const total = Math.max(0, ...ef.values());
  const lf = new Map<string, number>();
  const ls = new Map<string, number>();
  for (const n of [...order].reverse()) {
    const finish = Math.min(total, ...[...(g.edges.get(n) ?? [])].map((s) => ls.get(s) ?? total));
    lf.set(n, finish);
    ls.set(n, finish - (g.durationDays.get(n) ?? 0));
  }
  const slack = new Map(order.map((n) => [n, Math.max(0, ls.get(n)! - es.get(n)!)]));

  // Walk back from the latest-finishing node along predecessors that end exactly when it starts.
  const eps = 1e-6;
  const path: string[] = [];
  let cur = order.filter((n) => Math.abs(ef.get(n)! - total) < eps).sort((a, b) => (g.durationDays.get(b) ?? 0) - (g.durationDays.get(a) ?? 0))[0];
  while (cur) {
    path.unshift(cur);
    const start = es.get(cur)!;
    const candidates = [...(preds.get(cur) ?? [])].filter((p) => Math.abs(ef.get(p)! - start) < eps);
    cur = candidates.sort((a, b) => (g.durationDays.get(b) ?? 0) - (g.durationDays.get(a) ?? 0))[0];
  }
  const leafPath = path.filter((n) => isOutlineNode(n) || !(g.children.get(n)?.length));
  return { path: leafPath, days: total, earliestStartDays: es, slackDays: slack };
}

export interface ParallelGroup {
  /** Calendar day offset at which these become startable together. */
  wave: number;
  tasks: string[];
  /** Agent work that can run while the person does something else. */
  aiAlongside: string[];
}

/**
 * Groups of leaf tasks that don't depend on each other and become available in the
 * same wave (number of dependency steps from the start). Only groups of two or more.
 */
export function parallelGroups(plan: Plan, g: PlanGraph): ParallelGroup[] {
  const order = topoSort(g.nodes, g.edges);
  if (!order) return [];
  const preds = reverse(g.edges);
  const levelOf = new Map<string, number>();
  for (const n of order) {
    const ps = [...(preds.get(n) ?? [])];
    // Containers and finished work don't add a step.
    const step = (p: string) => levelOf.get(p)! + (g.children.get(p)?.length || isDone(plan, p) ? 0 : 1);
    levelOf.set(n, ps.length ? Math.max(...ps.map(step)) : 0);
  }
  const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
  const waves = new Map<number, string[]>();
  for (const n of order) {
    const t = byKey.get(n);
    if (!t || g.children.get(n)?.length || !["proposed", "not_started"].includes(t.progress)) continue;
    const l = levelOf.get(n)!;
    waves.set(l, [...(waves.get(l) ?? []), n]);
  }
  const groups: ParallelGroup[] = [];
  for (const [wave, tasks] of [...waves].sort((a, b) => a[0] - b[0])) {
    if (tasks.length < 2) continue;
    const ai = tasks.filter((k) => byKey.get(k)!.executionOwner !== "human");
    const human = tasks.filter((k) => byKey.get(k)!.executionOwner === "human");
    groups.push({ wave, tasks, aiAlongside: human.length ? ai : [] });
  }
  return groups;
}

const isDone = (plan: Plan, key: string) => plan.tasks.find((t) => t.key === key)?.progress === "done";

/**
 * A sensible order to work in: dependencies first, then earlier milestones, then tasks
 * that reduce uncertainty, sit on the critical path, or unlock the most later work.
 */
export function recommendedOrder(plan: Plan, g: PlanGraph, cp: CriticalPathResult | null): string[] {
  const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
  const msIndex = new Map(plan.milestones.map((m, i) => [m.key, i]));
  const critical = new Set(cp?.path ?? []);
  const unlocks = new Map(g.nodes.map((n) => [n, [...reachable(n, g.edges)].filter((m) => byKey.has(m)).length]));
  const preds = reverse(g.edges);
  const remaining = new Set(g.nodes);
  const done = new Set<string>();
  const out: string[] = [];
  const rank = (k: string) => {
    const t = byKey.get(k);
    return [
      isOutlineNode(k) ? 99 : (msIndex.get(t!.milestoneKey) ?? 99),
      t?.reducesUncertainty ? 0 : 1,
      critical.has(k) ? 0 : 1,
      -(unlocks.get(k) ?? 0),
      t?.priority ?? 5,
      g.nodes.indexOf(k),
    ];
  };
  const cmp = (a: string, b: string) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    return 0;
  };
  while (remaining.size) {
    const ready = [...remaining].filter((n) => [...(preds.get(n) ?? [])].every((p) => done.has(p) || !remaining.has(p)));
    if (!ready.length) break; // cycle; validation reports it
    // Containers and outline milestones finish silently once their inputs are done.
    const silent = ready.filter((n) => isOutlineNode(n) || g.children.get(n)?.length);
    const pick = silent.length ? silent[0] : ready.sort(cmp)[0];
    remaining.delete(pick);
    done.add(pick);
    const t = byKey.get(pick);
    if (!silent.length && t && ["proposed", "not_started"].includes(t.progress)) out.push(pick);
  }
  return out;
}

export interface Feasibility {
  status: "feasible" | "tight" | "infeasible" | "no_deadline";
  /** Projected finish using the realistic (high) estimate for outline milestones. */
  projectedFinish: string;
  /** Projected finish using the optimistic (low) estimate. */
  optimisticFinish: string;
  /** Days available until the goal's target date, or null without one. */
  daysAvailable: number | null;
  criticalPathDays: number;
  totalHumanHours: { low: number; high: number };
  hoursPerWeek: number;
  /** A date that fits the realistic estimate, when the current one doesn't. */
  suggestedTargetDate: string | null;
}

export function assessFeasibility(plan: Plan, input: PlanningInput, cp: CriticalPathResult | null): Feasibility {
  const hpw = hoursPerWeek(input);
  const remainingTasks = plan.tasks.filter((t) => t.progress !== "done" && t.progress !== "cancelled");
  const children = childrenOf(plan);
  const taskMinutes = remainingTasks.filter((t) => isLeaf(plan, t.key, children)).reduce((s, t) => s + humanWorkMinutes(t), 0);
  const outlines = plan.milestones.filter((m) => m.detail === "outline" && m.outline);
  const low = taskMinutes / 60 + outlines.reduce((s, m) => s + m.outline!.estimatedHoursLow, 0);
  const high = taskMinutes / 60 + outlines.reduce((s, m) => s + m.outline!.estimatedHoursHigh, 0);
  const capacityDays = (h: number) => (h / hpw) * 7;
  const cpDays = cp?.days ?? 0;
  const optimisticDays = Math.ceil(Math.max(cpDays * 0.85, capacityDays(low)));
  const realisticDays = Math.ceil(Math.max(cpDays, capacityDays(high)));
  const target = input.goal.targetDate;
  const daysAvailable = target ? daysBetween(input.today, target) : null;
  let status: Feasibility["status"] = "no_deadline";
  if (daysAvailable !== null) {
    status = optimisticDays > daysAvailable ? "infeasible" : realisticDays > daysAvailable ? "tight" : "feasible";
  }
  return {
    status,
    projectedFinish: addDays(input.today, realisticDays),
    optimisticFinish: addDays(input.today, optimisticDays),
    daysAvailable,
    criticalPathDays: Math.round(cpDays * 10) / 10,
    totalHumanHours: { low: Math.round(low * 10) / 10, high: Math.round(high * 10) / 10 },
    hoursPerWeek: hpw,
    suggestedTargetDate: status === "infeasible" || status === "tight" ? addDays(input.today, Math.ceil(realisticDays * 1.1)) : null,
  };
}

export interface PlanAnalysis {
  criticalPath: string[];
  criticalPathDays: number;
  /** Days each task can slip without moving the finish. */
  slackDays: Record<string, number>;
  parallelGroups: ParallelGroup[];
  recommendedOrder: string[];
  ownerMix: Record<"human" | "ai" | "collaborative", number>;
  feasibility: Feasibility;
  cycles: string[][];
}

export function analyzePlan(plan: Plan, input: PlanningInput): PlanAnalysis {
  const g = buildGraph(plan, input);
  const cycles = findCycles(g.nodes, g.edges);
  const cp = cycles.length ? null : criticalPath(g);
  const children = childrenOf(plan);
  const ownerMix = { human: 0, ai: 0, collaborative: 0 };
  for (const t of plan.tasks) if (t.progress !== "cancelled" && isLeaf(plan, t.key, children)) ownerMix[t.executionOwner]++;
  return {
    criticalPath: cp?.path ?? [],
    criticalPathDays: cp ? Math.round(cp.days * 10) / 10 : 0,
    slackDays: Object.fromEntries([...(cp?.slackDays ?? [])].filter(([k]) => !isOutlineNode(k)).map(([k, v]) => [k, Math.round(v * 10) / 10])),
    parallelGroups: cycles.length ? [] : parallelGroups(plan, g),
    recommendedOrder: cycles.length ? [] : recommendedOrder(plan, g, cp),
    ownerMix,
    feasibility: assessFeasibility(plan, input, cp),
    cycles,
  };
}
