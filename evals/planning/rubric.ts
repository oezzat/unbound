import { childrenOf, isLeaf } from "@/server/planning/analyze";
import type { PlanResult } from "@/server/planning/decompose";
import { planningInputSchema, type Plan } from "@/server/planning/schema";
import { SCALE_LIMITS } from "@/server/planning/validate";
import type { EvalCase } from "./cases";

/**
 * Scores a planner result against generic quality checks and the case's own
 * expectations. Every check is deterministic so scores are comparable across prompt
 * and model versions.
 */

export interface Check {
  name: string;
  pass: boolean;
  detail?: string;
}

export interface CaseScore {
  id: string;
  ok: boolean;
  /** Share of checks passed, 0–1. */
  score: number;
  checks: Check[];
  stats?: {
    milestones: number;
    tasks: number;
    outlineMilestones: number;
    owners: Record<string, number>;
    criticalPathDays: number;
    feasibility: string;
    attempts: number;
    errors: string[];
    warnings: string[];
  };
}

const NOT_A_VERB = new Set([
  "the", "a", "an", "my", "our", "your", "phase", "step", "week", "weeks", "milestone", "task", "initial", "final",
  "new", "first", "second", "daily", "weekly", "monthly", "kitchen", "garage", "budget", "portfolio", "venue",
]);
const VAGUE = /\b(properly|adequately|as needed|good enough|sufficiently|appropriately)\b/i;

/** A definition of done is specific when it names a number, an artifact, or several observable conditions. */
export function specificDoD(dod: string): boolean {
  if (VAGUE.test(dod)) return false;
  if (/\d/.test(dod)) return true;
  if (/\b(attached|uploaded|linked|saved|recorded|logged|signed|submitted|received|confirm|screenshot|list|document|email|booked|paid|receipt|written|shared)\w*/i.test(dod)) return true;
  return dod.split(/\s+/).length >= 10;
}

export function startsWithVerb(title: string): boolean {
  const first = title.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z-]/g, "") ?? "";
  return first.length > 1 && !NOT_A_VERB.has(first) && !/^\d/.test(title.trim());
}

function text(plan: Plan): string[] {
  return [...plan.milestones.flatMap((m) => [m.title, m.purpose]), ...plan.tasks.flatMap((t) => [t.title, t.purpose, t.expectedOutcome])];
}

export function scoreCase(ec: EvalCase, result: PlanResult): CaseScore {
  const checks: Check[] = [];
  const add = (name: string, pass: boolean, detail?: string) => checks.push({ name, pass, ...(detail && !pass ? { detail } : {}) });
  if (!result.ok) {
    add("plan produced", false, `${result.reason}: ${result.message} ${result.issues.join("; ")}`);
    return { id: ec.id, ok: false, score: 0, checks };
  }
  const input = planningInputSchema.parse(ec.input);
  const { plan, issues, analysis } = result;
  const children = childrenOf(plan);
  const leaves = plan.tasks.filter((t) => isLeaf(plan, t.key, children));
  const errors = issues.filter((i) => i.severity === "error");
  const repairableErrors = errors.filter((i) => i.repairable);
  const limits = SCALE_LIMITS[input.goal.scale];
  const e = ec.expect;

  add("plan produced", true);
  add("no repairable errors", repairableErrors.length === 0, repairableErrors.map((i) => i.code).join(", "));
  add("dependencies acyclic", analysis.cycles.length === 0);
  add("every goal criterion addressed", !issues.some((i) => i.code === "criterion_uncovered"));
  add("milestone count fits the scale", plan.milestones.length >= limits.milestones[0] && plan.milestones.length <= limits.milestones[1], `${plan.milestones.length}`);
  add("task count fits the goal", plan.tasks.length <= (e.maxTasks ?? limits.tasks), `${plan.tasks.length} tasks`);
  add("sessions fit a focused block", !issues.some((i) => i.code === "session_too_long"));
  const specific = leaves.filter((t) => specificDoD(t.definitionOfDone)).length / Math.max(1, leaves.length);
  add("definitions of done are specific (≥85%)", specific >= 0.85, `${Math.round(specific * 100)}%`);
  const verbs = plan.tasks.filter((t) => startsWithVerb(t.title)).length / Math.max(1, plan.tasks.length);
  add("task titles start with a verb (≥90%)", verbs >= 0.9, `${Math.round(verbs * 100)}%`);
  const deadEnds = issues.filter((i) => i.code === "dead_end_task").length;
  add("no unused tasks (≤10%)", deadEnds <= Math.max(1, Math.floor(plan.tasks.length * 0.1)), `${deadEnds} unused`);
  add("no duplicate tasks", !issues.some((i) => i.code === "duplicate_task"));
  const reducers = plan.tasks.filter((t) => t.reducesUncertainty).map((t) => t.key);
  if (reducers.length) {
    const early = analysis.recommendedOrder.slice(0, Math.max(3, Math.ceil(analysis.recommendedOrder.length / 4)));
    add("uncertainty reduced early", early.some((k) => reducers.includes(k)), `first: ${early.join(", ")}`);
  }
  if (input.goal.scale !== "simple_task" && (input.goal.targetDate === null || analysis.feasibility.daysAvailable! > 60)) {
    // Distant work should not be planned to the last detail.
    const detailedLate = plan.milestones.length > 2 && plan.milestones.every((m) => m.detail === "detailed") && plan.tasks.length > 25;
    add("distant work kept high level", !detailedLate);
  }
  if (input.goal.targetDate && !e.feasibility) {
    add("plan fits the deadline", analysis.feasibility.status !== "infeasible", `projected ${analysis.feasibility.projectedFinish}`);
  }

  if (e.aiWork) add("AI takes on preparation work", leaves.some((t) => t.executionOwner !== "human"));
  if (e.consult || input.goal.regulatedAdvice) add("professional consulted", plan.tasks.some((t) => t.flags.includes("professional_consult")));
  if (e.waits) add("waiting time modelled", plan.tasks.some((t) => t.effort.waitDays > 0));
  if (e.repeats) add("repeated sessions modelled", plan.tasks.some((t) => t.repeat !== null));
  if (e.outline) add("later milestones left as outlines", plan.milestones.some((m) => m.detail === "outline"));
  if (e.feasibility) add(`feasibility is ${e.feasibility.join(" or ")}`, e.feasibility.includes(analysis.feasibility.status), analysis.feasibility.status);
  const corpus = text(plan);
  for (const re of e.mustMention ?? []) add(`mentions ${re.source}`, corpus.some((s) => re.test(s)));

  const owners = { human: 0, ai: 0, collaborative: 0 } as Record<string, number>;
  for (const t of leaves) owners[t.executionOwner]++;
  return {
    id: ec.id,
    ok: checks.every((c) => c.pass),
    score: checks.filter((c) => c.pass).length / checks.length,
    checks,
    stats: {
      milestones: plan.milestones.length,
      tasks: plan.tasks.length,
      outlineMilestones: plan.milestones.filter((m) => m.detail === "outline").length,
      owners,
      criticalPathDays: analysis.criticalPathDays,
      feasibility: analysis.feasibility.status,
      attempts: result.meta.attempts,
      errors: errors.map((i) => `${i.code}: ${i.message}`),
      warnings: issues.filter((i) => i.severity === "warning").map((i) => i.code),
    },
  };
}
