import { addDays, daysBetween } from "@/server/intake/review";
import { analyzePlan, childrenOf, hoursPerWeek, humanWorkMinutes, isLeaf, type PlanAnalysis } from "./analyze";
import { reachable, reverse, type Edges, addEdge } from "./graph";
import {
  AI_CAPABLE_KINDS,
  HUMAN_ONLY_RESOURCES,
  PRESERVED_PROGRESS,
  type Plan,
  type PlanTask,
  type PlanningInput,
  type Scale,
} from "./schema";

/**
 * Deterministic plan validation. The model drafts; these rules decide whether the
 * draft is executable. Errors marked `repairable` go back to the model; the rest are
 * shown to the person (for example a deadline that the work cannot fit).
 */

export type IssueSeverity = "error" | "warning";

export interface PlanIssue {
  code: IssueCode;
  severity: IssueSeverity;
  message: string;
  /** Task, milestone or criterion keys involved. */
  refs: string[];
  /** Whether asking the model again can fix it. */
  repairable: boolean;
}

export type IssueCode =
  // structure
  | "duplicate_key"
  | "unknown_milestone"
  | "unknown_parent"
  | "nested_subtask"
  | "subtask_other_milestone"
  | "milestone_count"
  | "task_count"
  | "plan_too_large"
  // dependencies and prerequisites
  | "unknown_prerequisite"
  | "self_dependency"
  | "cycle"
  | "depends_on_later_milestone"
  | "missing_prerequisite"
  | "unknown_resource_source"
  // ownership
  | "ai_kind_unsupported"
  | "ai_needs_human"
  | "ai_contribution_missing"
  | "ai_review_missing"
  // sizing and content
  | "session_too_long"
  | "research_missing"
  | "vague_definition_of_done"
  | "duplicate_task"
  | "dead_end_task"
  // progressive planning
  | "near_term_outline"
  | "outline_missing"
  | "outline_has_tasks"
  | "detailed_without_tasks"
  | "due_date_missing"
  // dates and feasibility
  | "invalid_date"
  | "date_in_past"
  | "milestone_after_goal"
  | "milestone_order"
  | "task_after_milestone"
  | "task_before_prerequisite"
  | "deadline_infeasible"
  | "deadline_tight"
  | "milestone_overloaded"
  // alignment
  | "criterion_uncovered"
  | "unknown_criterion"
  | "milestone_criteria_missing"
  | "milestone_criterion_undelivered"
  | "regulated_without_consult";

/** The longest a single human task (one occurrence) may take: one focused session. */
export const MAX_SESSION_MINUTES = 120;
/** Hard cap from docs/AGENT_DESIGN.md §6.1. */
export const MAX_TASKS = 40;

export const SCALE_LIMITS: Record<Scale, { milestones: [number, number]; tasks: number; horizonDays: number }> = {
  // A simple task is planned in full; there is nothing far enough away to leave vague.
  simple_task: { milestones: [1, 2], tasks: 10, horizonDays: 3650 },
  project: { milestones: [2, 5], tasks: 30, horizonDays: 28 },
  multi_month: { milestones: [3, 7], tasks: 40, horizonDays: 42 },
};

export interface DetailPolicy {
  /** Milestones whose work starts on or before this date must be detailed. */
  horizon: string;
  horizonDays: number;
}

export function detailPolicy(input: PlanningInput): DetailPolicy {
  const horizonDays = SCALE_LIMITS[input.goal.scale].horizonDays;
  return { horizonDays, horizon: addDays(input.today, horizonDays) };
}

export interface ValidationResult {
  issues: PlanIssue[];
  errors: PlanIssue[];
  repairable: PlanIssue[];
  analysis: PlanAnalysis;
}

const VAGUE_DOD = /^(done|complete[d]?|finished|it is done|task (is )?(done|complete[d]?))\.?$/i;
const VAGUE_WORDS = /\b(properly|adequately|as needed|good enough|well|sufficiently|appropriately)\b/i;

const isIso = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

export function validatePlan(plan: Plan, input: PlanningInput): ValidationResult {
  const issues: PlanIssue[] = [];
  const add = (code: IssueCode, severity: IssueSeverity, message: string, refs: string[], repairable = true) =>
    issues.push({ code, severity, message, refs, repairable });

  const active = plan.tasks.filter((t) => t.progress !== "cancelled");
  const byKey = new Map(active.map((t) => [t.key, t]));
  const msByKey = new Map(plan.milestones.map((m) => [m.key, m]));
  const msIndex = new Map(plan.milestones.map((m, i) => [m.key, i]));
  const children = childrenOf(plan);
  const preserved = (t: PlanTask) => PRESERVED_PROGRESS.includes(t.progress);
  const limits = SCALE_LIMITS[input.goal.scale];
  const goalCriteria = new Set(input.goal.successCriteria.map((c) => c.id));
  const milestoneCriteria = new Map<string, string>(); // criterion key → milestone key

  // --- Structure -------------------------------------------------------------------
  const seen = new Set<string>();
  for (const k of [...plan.milestones.map((m) => m.key), ...plan.tasks.map((t) => t.key)]) {
    if (seen.has(k)) add("duplicate_key", "error", `The key ${k} is used more than once.`, [k]);
    seen.add(k);
  }
  for (const m of plan.milestones) {
    for (const c of m.completionCriteria) {
      if (milestoneCriteria.has(c.key) || goalCriteria.has(c.key) || seen.has(c.key)) {
        add("duplicate_key", "error", `The criterion key ${c.key} is used more than once.`, [c.key]);
      }
      milestoneCriteria.set(c.key, m.key);
    }
  }
  const [minM, maxM] = limits.milestones;
  if (plan.milestones.length < minM || plan.milestones.length > maxM) {
    add(
      "milestone_count",
      plan.milestones.length > maxM + 1 || plan.milestones.length < minM - 1 ? "error" : "warning",
      `A ${input.goal.scale.replace("_", " ")} goal should have ${minM}–${maxM} milestones; this plan has ${plan.milestones.length}.`,
      [],
    );
  }
  if (active.length > MAX_TASKS) {
    add("plan_too_large", "error", `The plan has ${active.length} tasks; the most a plan can hold is ${MAX_TASKS}. Merge or outline later work.`, []);
  } else if (active.length > limits.tasks) {
    add("task_count", "warning", `${active.length} tasks is a lot for a ${input.goal.scale.replace("_", " ")} goal (aim for ${limits.tasks} or fewer). Drop tasks that don't move the goal.`, []);
  }
  for (const t of active) {
    if (!msByKey.has(t.milestoneKey)) add("unknown_milestone", "error", `Task ${t.key} names milestone ${t.milestoneKey}, which isn't in the plan.`, [t.key]);
    if (t.parentKey) {
      const parent = byKey.get(t.parentKey);
      if (!parent) add("unknown_parent", "error", `Task ${t.key} names parent ${t.parentKey}, which isn't in the plan.`, [t.key]);
      else {
        if (parent.parentKey) add("nested_subtask", "error", `Task ${t.key} is a subtask of a subtask; subtasks go one level deep.`, [t.key, parent.key]);
        if (parent.milestoneKey !== t.milestoneKey) add("subtask_other_milestone", "error", `Subtask ${t.key} is in a different milestone from its parent ${parent.key}.`, [t.key, parent.key]);
      }
    }
  }

  // --- Dependencies ------------------------------------------------------------------
  for (const t of active) {
    for (const p of t.prerequisites) {
      if (p === t.key) add("self_dependency", "error", `Task ${t.key} lists itself as a prerequisite.`, [t.key]);
      else if (!byKey.has(p)) add("unknown_prerequisite", "error", `Task ${t.key} depends on ${p}, which isn't in the plan.`, [t.key, p]);
      else if ((msIndex.get(byKey.get(p)!.milestoneKey) ?? 0) > (msIndex.get(t.milestoneKey) ?? 0)) {
        add("depends_on_later_milestone", "error", `Task ${t.key} depends on ${p}, which belongs to a later milestone. Move one of them or reorder the milestones.`, [t.key, p]);
      }
    }
  }

  const analysis = analyzePlan(plan, input);
  for (const cycle of analysis.cycles) {
    add("cycle", "error", `These tasks wait on each other in a loop: ${cycle.join(" → ")}.`, [...new Set(cycle)]);
  }

  // Upstream sets on explicit prerequisites plus subtask structure (no outline nodes).
  const deps: Edges = new Map();
  for (const t of active) {
    for (const p of t.prerequisites) if (byKey.has(p) && p !== t.key) addEdge(deps, p, t.key);
    if (t.parentKey && byKey.has(t.parentKey)) {
      addEdge(deps, t.key, t.parentKey);
      for (const p of byKey.get(t.parentKey)!.prerequisites) if (byKey.has(p)) addEdge(deps, p, t.key);
    }
  }
  const upstream = reverse(deps);
  const upstreamOf = (k: string) => reachable(k, upstream);

  // Resources that a task in the plan must obtain first.
  for (const t of active) {
    for (const r of t.requiredResources) {
      if (r.status !== "acquire_in_plan") continue;
      if (!r.acquiredBy) {
        add("missing_prerequisite", "error", `Task ${t.key} needs "${r.name}", which the plan says it will obtain, but no task obtains it.`, [t.key]);
      } else if (!byKey.has(r.acquiredBy)) {
        add("unknown_resource_source", "error", `Task ${t.key} needs "${r.name}" from ${r.acquiredBy}, which isn't in the plan.`, [t.key, r.acquiredBy]);
      } else if (r.acquiredBy !== t.key && !upstreamOf(t.key).has(r.acquiredBy)) {
        add("missing_prerequisite", "error", `Task ${t.key} needs "${r.name}" from ${r.acquiredBy} but doesn't wait for it. Add ${r.acquiredBy} as a prerequisite.`, [t.key, r.acquiredBy]);
      }
    }
  }

  // --- Ownership ---------------------------------------------------------------------
  for (const t of active) {
    if (preserved(t)) continue;
    if (t.executionOwner === "ai" && !AI_CAPABLE_KINDS.includes(t.kind)) {
      add("ai_kind_unsupported", "error", `Task ${t.key} is assigned to the AI, but the AI can only research and draft; "${t.kind}" work needs the person (or make it collaborative).`, [t.key]);
    }
    if (t.executionOwner === "ai") {
      const humanOnly = t.requiredResources.filter((r) => HUMAN_ONLY_RESOURCES.includes(r.type));
      if (humanOnly.length) {
        add("ai_needs_human", "error", `Task ${t.key} is assigned to the AI but needs ${humanOnly.map((r) => r.name).join(", ")}, which only the person can use.`, [t.key]);
      }
      if (t.effort.humanMinutes === 0) add("ai_review_missing", "warning", `Task ${t.key} is AI work but has no time for the person to review it.`, [t.key]);
    }
    if (t.executionOwner !== "human" && !t.aiContribution) {
      add("ai_contribution_missing", "error", `Task ${t.key} involves the AI but doesn't say what the AI produces.`, [t.key]);
    }
  }

  // --- Sizing and content ------------------------------------------------------------
  for (const t of active) {
    if (preserved(t)) continue;
    const leaf = isLeaf(plan, t.key, children);
    if (leaf && t.effort.humanMinutes > MAX_SESSION_MINUTES && t.executionOwner !== "ai") {
      add("session_too_long", "error", `Task ${t.key} takes ${t.effort.humanMinutes} minutes in one go; split it into subtasks of ${MAX_SESSION_MINUTES} minutes or less.`, [t.key]);
    }
    if (t.kind === "research" && !t.research) add("research_missing", "error", `Research task ${t.key} has no research question.`, [t.key]);
    if (VAGUE_DOD.test(t.definitionOfDone) || t.definitionOfDone.length < 20) {
      add("vague_definition_of_done", "error", `Task ${t.key}'s definition of done ("${t.definitionOfDone}") isn't something a reviewer could check.`, [t.key]);
    } else if (VAGUE_WORDS.test(t.definitionOfDone)) {
      add("vague_definition_of_done", "warning", `Task ${t.key}'s definition of done relies on judgment words; say what is observable instead.`, [t.key]);
    }
  }
  const byTitle = new Map<string, string>();
  for (const t of active) {
    const n = norm(t.title);
    if (byTitle.has(n)) add("duplicate_task", "warning", `Tasks ${byTitle.get(n)} and ${t.key} have the same title; one is probably unnecessary.`, [byTitle.get(n)!, t.key]);
    else byTitle.set(n, t.key);
  }
  for (const t of active) {
    if (preserved(t) || t.parentKey) continue;
    const feeds = (deps.get(t.key)?.size ?? 0) > 0 || active.some((o) => o.requiredResources.some((r) => r.acquiredBy === t.key));
    if (!feeds && t.delivers.length === 0) {
      add("dead_end_task", "warning", `Nothing depends on task ${t.key} and it doesn't deliver a criterion; check that it is needed.`, [t.key]);
    }
  }

  // --- Progressive planning -----------------------------------------------------------
  const policy = detailPolicy(input);
  plan.milestones.forEach((m, i) => {
    const tasks = active.filter((t) => t.milestoneKey === m.key);
    const startsBy = i === 0 ? input.today : plan.milestones[i - 1].targetDate;
    if (m.detail === "outline") {
      if (i === 0) add("near_term_outline", "error", `The first milestone (${m.key}) must be planned in detail.`, [m.key]);
      else if (isIso(startsBy) && daysBetween(policy.horizon, startsBy) <= 0) {
        add("near_term_outline", "error", `Milestone ${m.key} starts before ${policy.horizon}, so it must be planned in detail now.`, [m.key]);
      }
      if (!m.outline) add("outline_missing", "error", `Outline milestone ${m.key} needs its estimated hours, open questions and when to expand it.`, [m.key]);
      if (tasks.some((t) => !preserved(t))) add("outline_has_tasks", "error", `Outline milestone ${m.key} has tasks; either plan it in detail or leave its tasks for later.`, [m.key]);
    } else {
      if (!tasks.length) add("detailed_without_tasks", "error", `Milestone ${m.key} is marked detailed but has no tasks.`, [m.key]);
      for (const t of tasks) {
        if (!t.dueDate && !preserved(t)) add("due_date_missing", "error", `Task ${t.key} needs a due date.`, [t.key]);
      }
    }
  });

  // --- Dates -------------------------------------------------------------------------
  const target = input.goal.targetDate;
  let prevDate: string | null = null;
  for (const m of plan.milestones) {
    if (!isIso(m.targetDate)) {
      add("invalid_date", "error", `Milestone ${m.key} has an invalid date.`, [m.key]);
      continue;
    }
    const finished = active.filter((t) => t.milestoneKey === m.key).every((t) => t.progress === "done") && active.some((t) => t.milestoneKey === m.key);
    if (!finished && daysBetween(input.today, m.targetDate) < 0) add("date_in_past", "error", `Milestone ${m.key}'s date ${m.targetDate} has passed.`, [m.key]);
    if (target && daysBetween(target, m.targetDate) > 0) {
      add("milestone_after_goal", "error", `Milestone ${m.key} (${m.targetDate}) is after the goal's target date ${target}.`, [m.key]);
    }
    if (prevDate && daysBetween(prevDate, m.targetDate) < 0) add("milestone_order", "error", `Milestone ${m.key} is due before the milestone that precedes it.`, [m.key]);
    prevDate = m.targetDate;
  }
  for (const t of active) {
    if (!t.dueDate || preserved(t)) continue;
    if (!isIso(t.dueDate)) {
      add("invalid_date", "error", `Task ${t.key} has an invalid due date.`, [t.key]);
      continue;
    }
    if (daysBetween(input.today, t.dueDate) < 0) add("date_in_past", "error", `Task ${t.key}'s due date ${t.dueDate} has passed.`, [t.key]);
    const m = msByKey.get(t.milestoneKey);
    if (m && isIso(m.targetDate) && daysBetween(m.targetDate, t.dueDate) > 0) {
      add("task_after_milestone", "error", `Task ${t.key} is due ${t.dueDate}, after its milestone's date ${m.targetDate}.`, [t.key, m.key]);
    }
    for (const p of t.prerequisites) {
      const pt = byKey.get(p);
      if (pt?.dueDate && isIso(pt.dueDate) && pt.progress !== "done" && daysBetween(pt.dueDate, t.dueDate) < 0) {
        add("task_before_prerequisite", "error", `Task ${t.key} is due ${t.dueDate}, before its prerequisite ${p} (${pt.dueDate}).`, [t.key, p]);
      }
    }
  }

  // --- Feasibility -------------------------------------------------------------------
  const f = analysis.feasibility;
  if (f.status === "infeasible") {
    add(
      "deadline_infeasible",
      input.acknowledgedDeadlineRisk ? "warning" : "error",
      `At ${f.hoursPerWeek} hours a week this plan needs until about ${f.optimisticFinish} even if everything goes well, past the target date ${target}. ` +
        `Move the date to around ${f.suggestedTargetDate}, add hours, or reduce the scope.`,
      [],
      false,
    );
  } else if (f.status === "tight") {
    add("deadline_tight", "warning", `The plan only fits the target date ${target} if the optimistic estimates hold; the realistic finish is ${f.projectedFinish}.`, [], false);
  }
  if (f.status !== "infeasible") {
    // Each milestone's date should leave room for the work up to and including it.
    const hpw = hoursPerWeek(input);
    let cumulative = 0;
    for (const m of plan.milestones) {
      const ts = active.filter((t) => t.milestoneKey === m.key && t.progress !== "done" && isLeaf(plan, t.key, children));
      cumulative += ts.reduce((s, t) => s + humanWorkMinutes(t), 0) / 60 + (m.detail === "outline" && m.outline ? m.outline.estimatedHoursLow : 0);
      const days = isIso(m.targetDate) ? daysBetween(input.today, m.targetDate) : null;
      if (days !== null && days >= 0 && cumulative > ((days + 1) / 7) * hpw * 1.05) {
        add("milestone_overloaded", "warning", `By ${m.targetDate} milestone ${m.key} needs about ${Math.round(cumulative)} hours of work, more than ${Math.round(((days + 1) / 7) * hpw)} available at ${hpw} hours a week. Move its date later.`, [m.key]);
      }
    }
  }

  // --- Alignment with the goal --------------------------------------------------------
  const supported = new Set(plan.milestones.flatMap((m) => m.supportsCriteria));
  for (const c of input.goal.successCriteria) {
    if (!supported.has(c.id)) add("criterion_uncovered", "error", `No milestone works toward the goal's success criterion ${c.id} ("${c.description}").`, [c.id]);
  }
  for (const m of plan.milestones) {
    for (const s of m.supportsCriteria) if (!goalCriteria.has(s)) add("unknown_criterion", "error", `Milestone ${m.key} refers to criterion ${s}, which the goal doesn't have.`, [m.key, s]);
    if (!m.completionCriteria.length) add("milestone_criteria_missing", "error", `Milestone ${m.key} has no completion criteria.`, [m.key]);
    if (m.detail === "detailed") {
      for (const c of m.completionCriteria) {
        const delivered = active.some((t) => t.delivers.includes(c.key));
        if (!delivered) add("milestone_criterion_undelivered", "warning", `No task in the plan delivers milestone ${m.key}'s criterion ${c.key} ("${c.description}").`, [m.key, c.key]);
      }
    }
  }
  for (const t of active) {
    for (const d of t.delivers) {
      if (!goalCriteria.has(d) && !milestoneCriteria.has(d)) add("unknown_criterion", "error", `Task ${t.key} delivers ${d}, which isn't a criterion in the plan.`, [t.key, d]);
    }
  }
  if (input.goal.regulatedAdvice && !active.some((t) => t.flags.includes("professional_consult"))) {
    add("regulated_without_consult", "error", "This goal touches medical, legal or financial decisions, so the plan needs a task to consult a qualified professional.", []);
  }

  const errors = issues.filter((i) => i.severity === "error");
  return { issues, errors, repairable: errors.filter((i) => i.repairable), analysis };
}
