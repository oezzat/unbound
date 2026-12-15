import type { LLMProvider } from "@/server/ai/provider";
import type { PlanAnalysis } from "./analyze";
import { finalize, generateWithRepairs, issueText, type PlanMeta } from "./decompose";
import { normalizeMilestone, normalizeTask } from "./normalize";
import { buildRegenerationMessage, PLANNER_SYSTEM_PROMPT } from "./prompt";
import {
  milestoneRegenerationOutputSchema,
  milestoneSchema,
  PRESERVED_PROGRESS,
  taskSchema,
  type MilestoneRegenerationOutput,
  type Plan,
  type PlanTask,
  type PlanningInput,
} from "./schema";
import { validatePlan, type PlanIssue } from "./validate";

/**
 * Regenerate (or expand from outline) one milestone without touching work that has
 * started. Tasks that are in progress, awaiting review or done are kept exactly as
 * they are; only not-started tasks of that milestone are replaced. Tasks elsewhere
 * that depended on a replaced task are re-pointed at what replaced it.
 */

export interface MilestoneChanges {
  milestoneKey: string;
  added: string[];
  removed: string[];
  kept: string[];
  /** Dependencies outside the milestone that were re-pointed: task, old prerequisite, new prerequisites. */
  rewired: Array<{ task: string; from: string; to: string[] }>;
  summary: string;
}

export type RegenerationResult =
  | {
      ok: true;
      status: "valid" | "needs_review";
      plan: Plan;
      changes: MilestoneChanges;
      issues: PlanIssue[];
      analysis: PlanAnalysis;
      meta: PlanMeta;
    }
  | { ok: false; reason: "refusal" | "invalid_output" | "truncated" | "not_found"; message: string; issues: string[]; meta?: PlanMeta };

const isReplaceable = (t: PlanTask) => t.progress === "proposed" || t.progress === "not_started";

/** Pure merge of a regenerated milestone into the plan. Throws a ZodError on malformed output. */
export function mergeMilestone(plan: Plan, milestoneKey: string, out: MilestoneRegenerationOutput): { plan: Plan; changes: MilestoneChanges } {
  const own = plan.tasks.filter((t) => t.milestoneKey === milestoneKey);
  const removed = own.filter(isReplaceable).map((t) => t.key);
  const removedSet = new Set(removed);
  const kept = own.filter((t) => !isReplaceable(t)).map((t) => t.key);

  // Fresh, collision-free keys for everything the model returned.
  const taken = new Set([...plan.tasks.map((t) => t.key), ...plan.milestones.map((m) => m.key)]);
  const outKeys = new Set(out.tasks.map((t) => t.key.trim()));
  const keyMap = new Map<string, string>();
  let n = 1;
  for (const t of out.tasks) {
    let k: string;
    do k = `${milestoneKey}-T${n++}`;
    while (taken.has(k));
    taken.add(k);
    keyMap.set(t.key.trim(), k);
  }
  // A reference to a key the model defined means the new task; otherwise an existing one.
  const ref = (k: string) => (outKeys.has(k.trim()) ? keyMap.get(k.trim())! : k.trim());

  const milestone = milestoneSchema.parse({ ...(normalizeMilestone(out.milestone) as object), key: milestoneKey });
  const newTasks: PlanTask[] = out.tasks.map((t) => {
    const normalized = normalizeTask({
      ...t,
      key: ref(t.key),
      milestoneKey,
      parentKey: t.parentKey ? ref(t.parentKey) : null,
      prerequisites: t.prerequisites.map(ref),
      requiredResources: t.requiredResources.map((r) => ({ ...r, acquiredBy: r.acquiredBy ? ref(r.acquiredBy) : null })),
    });
    return taskSchema.parse(normalized);
  });

  // What replaces each removed task: what the model said, else the milestone's final tasks.
  const replacements = new Map<string, string[]>();
  out.tasks.forEach((t, i) => {
    for (const old of t.replaces) if (removedSet.has(old.trim())) replacements.set(old.trim(), [...(replacements.get(old.trim()) ?? []), newTasks[i].key]);
  });
  const newKeys = new Set(newTasks.map((t) => t.key));
  const isPrereqOfNew = new Set(newTasks.flatMap((t) => t.prerequisites));
  const sinks = newTasks.filter((t) => !t.parentKey && !isPrereqOfNew.has(t.key)).map((t) => t.key);
  const replacementFor = (k: string) => replacements.get(k) ?? sinks;

  const validCriteria = new Set(plan.milestones.filter((m) => m.key !== milestoneKey).flatMap((m) => m.completionCriteria.map((c) => c.key)));
  for (const c of milestone.completionCriteria) validCriteria.add(c.key);
  const ownCriteria = new Set(plan.milestones.find((m) => m.key === milestoneKey)?.completionCriteria.map((c) => c.key) ?? []);

  const rewired: MilestoneChanges["rewired"] = [];
  const untouched = plan.tasks.filter((t) => !removedSet.has(t.key));
  const updated = untouched.map((t) => {
    const touchesRemoved = t.prerequisites.some((p) => removedSet.has(p)) || t.requiredResources.some((r) => r.acquiredBy && removedSet.has(r.acquiredBy));
    const staleDelivers = t.delivers.some((d) => ownCriteria.has(d) && !validCriteria.has(d));
    if (!touchesRemoved && !staleDelivers) return t; // same object: untouched work stays byte-identical
    const copy = structuredClone(t);
    const started = PRESERVED_PROGRESS.includes(t.progress);
    copy.prerequisites = [
      ...new Set(
        t.prerequisites.flatMap((p) => {
          if (!removedSet.has(p)) return [p];
          // Work that already started doesn't wait on new work.
          const to = started ? [] : replacementFor(p);
          rewired.push({ task: t.key, from: p, to });
          return to;
        }),
      ),
    ];
    copy.requiredResources = t.requiredResources.map((r) =>
      r.acquiredBy && removedSet.has(r.acquiredBy) ? { ...r, acquiredBy: replacementFor(r.acquiredBy)[0] ?? null } : r,
    );
    copy.delivers = t.delivers.filter((d) => !ownCriteria.has(d) || validCriteria.has(d));
    return copy;
  });

  // New tasks go after the last task of this or an earlier milestone.
  const msIdx = new Map(plan.milestones.map((m, i) => [m.key, i]));
  const target = msIdx.get(milestoneKey) ?? 0;
  const insertAt = updated.reduce((acc, t, i) => ((msIdx.get(t.milestoneKey) ?? 0) <= target ? i + 1 : acc), 0);
  const tasks = [...updated];
  tasks.splice(insertAt, 0, ...newTasks);

  return {
    plan: {
      ...plan,
      milestones: plan.milestones.map((m) => (m.key === milestoneKey ? milestone : m)),
      tasks,
    },
    changes: { milestoneKey, added: [...newKeys], removed, kept, rewired, summary: out.summary.trim().slice(0, 1000) },
  };
}

export async function regenerateMilestone(
  provider: LLMProvider,
  opts: { input: PlanningInput; plan: Plan; milestoneKey: string; mode?: "regenerate" | "expand"; feedback?: string | null },
  signal?: AbortSignal,
): Promise<RegenerationResult> {
  const { input, plan, milestoneKey } = opts;
  const mode = opts.mode ?? "regenerate";
  const target = plan.milestones.find((m) => m.key === milestoneKey);
  if (!target) return { ok: false, reason: "not_found", message: "That milestone isn't in this plan.", issues: [] };

  // Only problems the regeneration introduces drive repairs.
  const baseline = new Set(validatePlan(plan, input).issues.map(issueText));

  const result = await generateWithRepairs({
    provider,
    system: PLANNER_SYSTEM_PROMPT,
    firstMessage: buildRegenerationMessage({ input, plan, milestoneKey, mode, feedback: opts.feedback?.trim() || null }),
    schema: milestoneRegenerationOutputSchema,
    what: "milestone with its tasks",
    signal,
    build: (out) => {
      const merged = mergeMilestone(plan, milestoneKey, out);
      const v = validatePlan(merged.plan, input);
      const problems = v.repairable.map(issueText).filter((p) => !baseline.has(p));
      if (mode === "expand" && merged.plan.milestones.find((m) => m.key === milestoneKey)!.detail !== "detailed") {
        problems.push(`Milestone ${milestoneKey} must be returned as detailed, with its tasks.`);
      }
      return { value: merged, problems };
    },
  });
  if (!result.ok) return result;
  const final = finalize(result.value.plan, input);
  return { ok: true, ...final, changes: result.value.changes, meta: result.meta };
}
