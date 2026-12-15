import { planSchema, type Plan, type PlanOutput, type TaskOutput, type MilestoneOutput, type PlanTask } from "./schema";

/**
 * Turn the model's wire output into a `Plan`: trim and cap text, round numbers, clamp
 * ranges, drop duplicate list entries. It never invents content; anything missing
 * that the plan needs fails `planSchema` and goes back to the model as a repair.
 */

const clean = (s: string | null | undefined, max: number): string => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
};
const cleanOrNull = (s: string | null | undefined, max: number): string | null => clean(s, max) || null;
const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
const int = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min);
const num = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min);
const keyOf = (s: string) => clean(s, 40);
const keys = (xs: string[], max: number) => uniq(xs.map(keyOf).filter(Boolean)).slice(0, max);
const texts = (xs: string[], each: number, max: number) => uniq(xs.map((x) => clean(x, each)).filter(Boolean)).slice(0, max);

export function normalizeMilestone(m: MilestoneOutput): unknown {
  return {
    key: keyOf(m.key),
    title: clean(m.title, 200),
    purpose: clean(m.purpose, 1000),
    targetDate: clean(m.targetDate, 10),
    detail: m.detail,
    supportsCriteria: keys(m.supportsCriteria, 8),
    completionCriteria: m.completionCriteria.slice(0, 5).map((c) => {
      const isMetric = c.type === "metric" && c.metricTarget !== null && Number.isFinite(c.metricTarget) && c.metricComparator !== null;
      return {
        key: keyOf(c.key),
        description: clean(c.description, 1000),
        type: c.type === "metric" && !isMetric ? "boolean" : c.type,
        metricTarget: isMetric ? c.metricTarget : null,
        metricUnit: isMetric ? cleanOrNull(c.metricUnit, 40) : null,
        metricComparator: isMetric ? c.metricComparator : null,
        verificationMethod: c.verificationMethod === "metric" && !isMetric ? "evidence" : c.verificationMethod,
      };
    }),
    outline: m.outline
      ? {
          estimatedHoursLow: num(m.outline.estimatedHoursLow, 0, 10_000),
          estimatedHoursHigh: num(Math.max(m.outline.estimatedHoursHigh, m.outline.estimatedHoursLow), 0, 10_000),
          scope: clean(m.outline.scope, 1500),
          openQuestions: texts(m.outline.openQuestions, 500, 8),
          expandWhen: clean(m.outline.expandWhen, 500),
        }
      : null,
  };
}

export function normalizeTask(t: TaskOutput, progress: PlanTask["progress"] = "proposed"): unknown {
  const key = keyOf(t.key);
  return {
    key,
    milestoneKey: keyOf(t.milestoneKey),
    parentKey: t.parentKey ? keyOf(t.parentKey) || null : null,
    title: clean(t.title, 300),
    purpose: clean(t.purpose, 1000),
    expectedOutcome: clean(t.expectedOutcome, 2000),
    definitionOfDone: clean(t.definitionOfDone, 2000),
    kind: t.kind,
    executionOwner: t.executionOwner,
    ownerRationale: clean(t.ownerRationale, 500),
    aiContribution: t.executionOwner === "human" ? null : cleanOrNull(t.aiContribution, 1000),
    effort: {
      humanMinutes: int(t.effort.humanMinutes, 0, 100_000),
      aiMinutes: t.executionOwner === "human" ? 0 : int(t.effort.aiMinutes, 0, 100_000),
      waitDays: num(t.effort.waitDays, 0, 365),
      confidence: t.effort.confidence,
    },
    repeat:
      t.repeat && Number.isFinite(t.repeat.count) && t.repeat.count > 1
        ? { count: int(t.repeat.count, 1, 365), perWeek: num(t.repeat.perWeek, 0.1, 14) }
        : null,
    requiredResources: t.requiredResources.slice(0, 12).map((r) => ({
      name: clean(r.name, 200),
      type: r.type,
      status: r.status,
      acquiredBy: r.status === "acquire_in_plan" && r.acquiredBy ? keyOf(r.acquiredBy) || null : null,
      costAmount: r.costAmount !== null && Number.isFinite(r.costAmount) && r.costAmount >= 0 ? r.costAmount : null,
    })),
    research: t.research
      ? { question: clean(t.research.question, 2000), outputSpec: clean(t.research.outputSpec, 1000), depth: t.research.depth }
      : null,
    prerequisites: keys(t.prerequisites, 20),
    externalPrerequisites: texts(t.externalPrerequisites, 500, 8),
    verification: { method: t.verification.method, evidence: clean(t.verification.evidence, 1000) },
    blockers: t.blockers
      .slice(0, 6)
      .map((b) => ({ description: clean(b.description, 500), likelihood: b.likelihood, mitigation: clean(b.mitigation, 500) }))
      .filter((b) => b.description),
    delivers: keys(t.delivers, 8),
    reducesUncertainty: t.reducesUncertainty,
    flags: uniq(t.flags).slice(0, 3),
    priority: int(t.priority, 1, 5),
    energy: t.energy,
    dueDate: cleanOrNull(t.dueDate, 10),
    progress,
  };
}

/** Throws a ZodError when the output can't form a plan. */
export function normalizePlan(out: PlanOutput): Plan {
  return planSchema.parse({
    summary: clean(out.summary, 2000),
    assumptions: texts(out.assumptions, 500, 20),
    milestones: out.milestones.map(normalizeMilestone),
    tasks: out.tasks.map((t) => normalizeTask(t)),
  });
}
