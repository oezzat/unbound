import { describe, expect, it } from "vitest";
import type { LLMProvider, StructuredRequest, StructuredResponse } from "@/server/ai/provider";
import { SCENARIOS } from "@/server/intake/fixtures";
import { buildApproval, reviewFormSchema } from "@/server/intake/approve";
import { normalize, review } from "@/server/intake/review";
import { analyzePlan } from "@/server/planning/analyze";
import { decomposeGoal, finalize, MAX_REPAIRS, sanitizeDependencies } from "@/server/planning/decompose";
import {
  passportInput,
  passportPlan,
  task,
  tenKExpandM3,
  tenKInput,
  tenKPlan,
  tenKRegenerateM1,
} from "@/server/planning/fixtures";
import { findCycles, topoSort } from "@/server/planning/graph";
import { planningInputFromApproval } from "@/server/planning/input";
import { normalizePlan } from "@/server/planning/normalize";
import { buildPlannerUserMessage, PLANNER_SYSTEM_PROMPT } from "@/server/planning/prompt";
import { mergeMilestone, regenerateMilestone } from "@/server/planning/regenerate";
import { planningInputSchema, type Plan, type PlanOutput, type PlanningInput } from "@/server/planning/schema";
import { validatePlan, type IssueCode } from "@/server/planning/validate";

const TODAY = "2026-12-15";

class ScriptedProvider implements LLMProvider {
  id = "scripted";
  model = "scripted-model";
  requests: Array<Pick<StructuredRequest<never>, "system" | "messages">> = [];
  constructor(private readonly replies: Array<Partial<StructuredResponse> & { output: unknown }>) {}
  async generateStructured(req: StructuredRequest<never>): Promise<StructuredResponse> {
    this.requests.push(structuredClone({ system: req.system, messages: req.messages }));
    const r = this.replies[Math.min(this.requests.length - 1, this.replies.length - 1)];
    return { text: JSON.stringify(r.output), stopReason: "end", usage: { inputTokens: 100, outputTokens: 50 }, model: this.model, ...r };
  }
}

const tenK = (): { input: PlanningInput; plan: Plan } => ({ input: planningInputSchema.parse(tenKInput(TODAY)), plan: normalizePlan(tenKPlan(TODAY)) });
const codes = (plan: Plan, input: PlanningInput) => validatePlan(plan, input).issues.map((i) => i.code);
const errorCodes = (plan: Plan, input: PlanningInput) => validatePlan(plan, input).errors.map((i) => i.code);
function mutate(out: PlanOutput, f: (o: PlanOutput) => void): PlanOutput {
  const c = structuredClone(out);
  f(c);
  return c;
}
const t = (o: PlanOutput, key: string) => o.tasks.find((x) => x.key === key)!;

describe("graph helpers", () => {
  it("finds a cycle and names it as a closed path", () => {
    const edges = new Map([
      ["A", new Set(["B"])],
      ["B", new Set(["C"])],
      ["C", new Set(["A"])],
      ["C2", new Set(["C2"])],
    ]);
    const cycles = findCycles(["A", "B", "C", "C2", "D"], edges);
    expect(cycles).toContainEqual(["A", "B", "C", "A"]);
    expect(cycles).toContainEqual(["C2", "C2"]);
    expect(topoSort(["A", "B", "C"], edges)).toBeNull();
  });
});

describe("reference plans", () => {
  it("the 10K plan is valid, with a critical path, parallel work and an order that starts with unknowns", () => {
    const { input, plan } = tenK();
    const v = validatePlan(plan, input);
    expect(v.errors).toEqual([]);
    const a = v.analysis;
    expect(a.criticalPath).toEqual(["T2", "T3", "T4", "T5", "T6", "@M3"]);
    expect(a.feasibility.status).toBe("feasible");
    // Research by the agent runs while the person goes shoe shopping.
    expect(a.parallelGroups[0]).toMatchObject({ wave: 0, tasks: ["T1", "T2"], aiAlongside: ["T1"] });
    expect(a.recommendedOrder).toEqual(["T1", "T2", "T3", "T4", "T5", "T6"]);
    expect(a.ownerMix).toEqual({ human: 4, ai: 1, collaborative: 1 });
    expect(a.slackDays.T1).toBeGreaterThan(0);
    expect(a.slackDays.T5).toBe(0);
  });

  it("the passport plan accounts for the processing wait", () => {
    const input = planningInputSchema.parse(passportInput(TODAY));
    const v = validatePlan(normalizePlan(passportPlan(TODAY)), input);
    expect(v.errors).toEqual([]);
    expect(v.analysis.criticalPathDays).toBeGreaterThan(42);
    expect(v.analysis.criticalPath.at(-1)).toBe("T5");
  });
});

describe("validation", () => {
  const base = tenKPlan(TODAY);
  const input = planningInputSchema.parse(tenKInput(TODAY));
  const check = (f: (o: PlanOutput) => void) => normalizePlan(mutate(base, f));

  it.each<[string, (o: PlanOutput) => void, IssueCode]>([
    ["a dependency loop", (o) => t(o, "T3").prerequisites.push("T4"), "cycle"],
    ["an unknown prerequisite", (o) => t(o, "T4").prerequisites.push("T99"), "unknown_prerequisite"],
    ["a dependency on a later milestone", (o) => t(o, "T4").prerequisites.push("T6"), "depends_on_later_milestone"],
    ["a needed resource whose task isn't waited for", (o) => (t(o, "T3").prerequisites = []), "missing_prerequisite"],
    ["an acquired resource with no source", (o) => (t(o, "T3").requiredResources[0].acquiredBy = null), "missing_prerequisite"],
    ["a session longer than two hours", (o) => (t(o, "T2").effort.humanMinutes = 240), "session_too_long"],
    ["AI assigned to physical work", (o) => Object.assign(t(o, "T2"), { executionOwner: "ai", aiContribution: "x" }), "ai_kind_unsupported"],
    ["AI needing money", (o) => Object.assign(t(o, "T2"), { executionOwner: "ai", kind: "research", aiContribution: "x", research: { question: "q", outputSpec: "s", depth: "quick" } }), "ai_needs_human"],
    ["AI task without its contribution", (o) => (t(o, "T1").aiContribution = null), "ai_contribution_missing"],
    ["a research task with no question", (o) => (t(o, "T1").research = null), "research_missing"],
    ["a vague definition of done", (o) => (t(o, "T2").definitionOfDone = "Done."), "vague_definition_of_done"],
    ["an outline first milestone", (o) => Object.assign(o.milestones[0], { detail: "outline", outline: o.milestones[2].outline }), "near_term_outline"],
    ["an outline milestone inside the detail horizon", (o) => { Object.assign(o.milestones[1], { detail: "outline", outline: o.milestones[2].outline }); o.tasks = o.tasks.filter((x) => x.milestoneKey !== "M2"); }, "near_term_outline"],
    ["a detailed task without a due date", (o) => (t(o, "T2").dueDate = null), "due_date_missing"],
    ["a milestone after the goal date", (o) => (o.milestones[2].targetDate = "2027-12-31"), "milestone_after_goal"],
    ["milestones out of order", (o) => (o.milestones[1].targetDate = o.milestones[0].targetDate.replace(/\d\d$/, "01")), "milestone_order"],
    ["a task due after its milestone", (o) => (t(o, "T4").dueDate = o.milestones[1].targetDate), "task_after_milestone"],
    ["a task due before its prerequisite", (o) => (t(o, "T4").dueDate = t(o, "T1").dueDate), "task_before_prerequisite"],
    ["a date in the past", (o) => (t(o, "T1").dueDate = "2026-01-01"), "date_in_past"],
    ["a goal criterion nothing works toward", (o) => o.milestones.forEach((m) => (m.supportsCriteria = [])), "criterion_uncovered"],
    ["a reference to an unknown criterion", (o) => t(o, "T6").delivers.push("M9-C9"), "unknown_criterion"],
    ["a subtask of a subtask", (o) => { o.tasks.push(task({ key: "S1", milestoneKey: "M1", parentKey: "T2", title: "Measure feet" }), task({ key: "S2", milestoneKey: "M1", parentKey: "S1", title: "Find tape measure" })); }, "nested_subtask"],
  ])("flags %s", (_name, f, code) => {
    expect(errorCodes(check(f), input)).toContain(code);
  });

  it("warns about tasks nothing uses, and duplicates", () => {
    const plan = check((o) => o.tasks.push(task({ key: "T7", milestoneKey: "M1", title: "Find a beginner 8-week 10K plan for three runs a week", dueDate: o.milestones[0].targetDate })));
    const c = codes(plan, input);
    expect(c).toContain("dead_end_task");
    expect(c).toContain("duplicate_task");
  });

  it("treats a container's work as its subtasks'", () => {
    const plan = check((o) => {
      t(o, "T2").effort.humanMinutes = 0;
      o.tasks.push(
        task({ key: "S1", milestoneKey: "M1", parentKey: "T2", title: "Shortlist two running shops nearby", dueDate: t(o, "T2").dueDate, definitionOfDone: "Two shops with gait analysis named in a note." }),
        task({ key: "S2", milestoneKey: "M1", parentKey: "T2", title: "Visit the shop and buy shoes", prerequisites: ["S1"], dueDate: t(o, "T2").dueDate, definitionOfDone: "Receipt for running shoes attached." }),
      );
    });
    const v = validatePlan(plan, input);
    expect(v.errors).toEqual([]);
    // T3 waits for T2, which finishes only when both subtasks do.
    expect(v.analysis.criticalPath.slice(0, 3)).toEqual(["S1", "S2", "T3"]);
    expect(v.analysis.recommendedOrder).not.toContain("T2");
  });

  it("an unreachable deadline is reported, not repaired; acknowledged risk downgrades it", () => {
    const slow = planningInputSchema.parse({ ...tenKInput(TODAY), context: { timezone: "UTC", hoursPerWeek: 1 } });
    const v = validatePlan(normalizePlan(base), slow);
    const issue = v.issues.find((i) => i.code === "deadline_infeasible")!;
    expect(issue).toMatchObject({ severity: "error", repairable: false });
    expect(issue.message).toMatch(/Move the date to around \d{4}-\d{2}-\d{2}/);
    expect(v.analysis.feasibility.suggestedTargetDate! > slow.goal.targetDate!).toBe(true);
    const ack = validatePlan(normalizePlan(base), { ...slow, acknowledgedDeadlineRisk: true });
    expect(ack.issues.find((i) => i.code === "deadline_infeasible")!.severity).toBe("warning");
  });

  it("requires a professional consult on regulated goals", () => {
    const regulated = { ...input, goal: { ...input.goal, regulatedAdvice: true } };
    expect(errorCodes(normalizePlan(base), regulated)).toContain("regulated_without_consult");
    const withConsult = check((o) => t(o, "T2").flags.push("professional_consult"));
    expect(errorCodes(withConsult, regulated)).not.toContain("regulated_without_consult");
  });

  it("finished work isn't held to future dates", () => {
    const plan = normalizePlan(base);
    plan.tasks[0] = { ...plan.tasks[0], progress: "done", dueDate: "2026-12-01" };
    expect(errorCodes(plan, input)).toEqual([]);
  });
});

describe("decomposeGoal", () => {
  const input = planningInputSchema.parse(tenKInput(TODAY));

  it("returns a valid plan from one call, with analysis", async () => {
    const p = new ScriptedProvider([{ output: tenKPlan(TODAY) }]);
    const r = await decomposeGoal(p, input);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.status).toBe("valid");
    expect(r.plan.tasks).toHaveLength(6);
    expect(r.analysis.criticalPath.length).toBeGreaterThan(0);
    expect(r.meta).toMatchObject({ attempts: 1, usage: { inputTokens: 100, outputTokens: 50 } });
    expect(p.requests[0].system).toBe(PLANNER_SYSTEM_PROMPT);
  });

  it("feeds validation problems back and accepts the repaired plan", async () => {
    const broken = mutate(tenKPlan(TODAY), (o) => t(o, "T3").prerequisites.push("T4"));
    const p = new ScriptedProvider([{ output: broken }, { output: tenKPlan(TODAY) }]);
    const r = await decomposeGoal(p, input);
    expect(r.ok && r.status).toBe("valid");
    expect(r.meta.attempts).toBe(2);
    const repair = p.requests[1].messages.at(-1)!.content;
    expect(repair).toContain("[cycle]");
    expect(repair).toContain("T3 → T4 → T3");
  });

  it("repairs malformed JSON and schema errors", async () => {
    const noTitle = mutate(tenKPlan(TODAY), (o) => (t(o, "T1").title = " "));
    const p = new ScriptedProvider([{ output: null, text: "{oops" }, { output: noTitle }, { output: tenKPlan(TODAY) }]);
    const r = await decomposeGoal(p, input);
    expect(r.ok).toBe(true);
    expect(r.meta.attempts).toBe(3);
    expect(p.requests[1].messages.at(-1)!.content).toContain("not valid JSON");
    expect(p.requests[2].messages.at(-1)!.content).toMatch(/tasks\.0\.title/);
  });

  it("after the last repair, returns the plan flagged with unsafe dependencies removed", async () => {
    const broken = mutate(tenKPlan(TODAY), (o) => t(o, "T3").prerequisites.push("T4"));
    const p = new ScriptedProvider([{ output: broken }]);
    const r = await decomposeGoal(p, input);
    expect(r.meta.attempts).toBe(MAX_REPAIRS + 1);
    if (!r.ok) throw new Error("expected a plan");
    expect(r.plan.tasks.find((x) => x.key === "T3")!.prerequisites).toEqual(["T2"]);
    expect(r.issues.some((i) => i.code === "cycle" && i.message.startsWith("Removed the dependency T4 → T3"))).toBe(true);
    expect(r.analysis.cycles).toEqual([]);
  });

  it("does not loop on a deadline the work can't fit", async () => {
    const slow = planningInputSchema.parse({ ...tenKInput(TODAY), context: { timezone: "UTC", hoursPerWeek: 1 } });
    const p = new ScriptedProvider([{ output: tenKPlan(TODAY) }]);
    const r = await decomposeGoal(p, slow);
    expect(r.meta.attempts).toBe(1);
    expect(r.ok && r.status).toBe("needs_review");
  });

  it("stops on a refusal", async () => {
    const r = await decomposeGoal(new ScriptedProvider([{ output: null, stopReason: "refusal" }]), input);
    expect(r).toMatchObject({ ok: false, reason: "refusal" });
  });

  it("gives up with the problems when no attempt is usable", async () => {
    const r = await decomposeGoal(new ScriptedProvider([{ output: { summary: 1 } }]), input);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("invalid_output");
    expect(r.issues.length).toBeGreaterThan(0);
  });
});

describe("sanitizeDependencies", () => {
  it("removes self, unknown and loop-closing edges only", () => {
    const plan = normalizePlan(mutate(tenKPlan(TODAY), (o) => {
      t(o, "T1").prerequisites.push("T1", "T42");
      t(o, "T3").prerequisites.push("T4");
    }));
    const { plan: safe, removed } = sanitizeDependencies(plan);
    expect(removed).toEqual(expect.arrayContaining([{ from: "T1", to: "T1" }, { from: "T42", to: "T1" }, { from: "T4", to: "T3" }]));
    expect(safe.tasks.find((x) => x.key === "T4")!.prerequisites).toEqual(["T1", "T3"]);
  });
});

describe("milestone regeneration", () => {
  it("replaces not-started work, keeps finished work untouched, and re-points dependents", () => {
    const { input, plan } = tenK();
    plan.tasks[0] = { ...plan.tasks[0], progress: "done" }; // T1 research finished
    const doneT1 = plan.tasks[0];
    const { plan: next, changes } = mergeMilestone(plan, "M1", tenKRegenerateM1(TODAY));
    expect(changes.removed).toEqual(["T2", "T3", "T4"]);
    expect(changes.kept).toEqual(["T1"]);
    expect(changes.added).toEqual(["M1-T1", "M1-T2", "M1-T3"]);
    expect(next.tasks.find((x) => x.key === "T1")).toBe(doneT1);
    // The new baseline waits for the new shoes; the schedule waits for the finished research.
    expect(next.tasks.find((x) => x.key === "M1-T2")!.prerequisites).toEqual(["M1-T1"]);
    expect(next.tasks.find((x) => x.key === "M1-T2")!.requiredResources[0].acquiredBy).toBe("M1-T1");
    expect(next.tasks.find((x) => x.key === "M1-T3")!.prerequisites).toEqual(["T1", "M1-T2"]);
    // M2's training block depended on the replaced T4 and now waits for its replacement.
    expect(next.tasks.find((x) => x.key === "T5")!.prerequisites).toEqual(["M1-T3"]);
    expect(changes.rewired).toEqual([{ task: "T5", from: "T4", to: ["M1-T3"] }]);
    expect(next.tasks.map((x) => x.key)).toEqual(["T1", "M1-T1", "M1-T2", "M1-T3", "T5", "T6"]);
    expect(validatePlan(next, input).errors).toEqual([]);
  });

  it("never replaces work that is in progress or awaiting review", () => {
    const { plan } = tenK();
    plan.tasks[1] = { ...plan.tasks[1], progress: "in_progress" };
    plan.tasks[2] = { ...plan.tasks[2], progress: "awaiting_review" };
    const { plan: next, changes } = mergeMilestone(plan, "M1", tenKRegenerateM1(TODAY));
    expect(changes.kept).toEqual(["T2", "T3"]);
    expect(changes.removed).toEqual(["T1", "T4"]);
    expect(next.tasks.find((x) => x.key === "T2")).toEqual(plan.tasks[1]);
    expect(next.tasks.find((x) => x.key === "T3")).toEqual(plan.tasks[2]);
  });

  it("without an explicit replacement, dependents wait for the milestone's last new tasks", () => {
    const { plan } = tenK();
    const out = tenKRegenerateM1(TODAY);
    out.tasks.forEach((x) => (x.replaces = []));
    const { plan: next } = mergeMilestone(plan, "M1", out);
    expect(next.tasks.find((x) => x.key === "T5")!.prerequisites).toEqual(["M1-T3"]);
  });

  it("regenerates through the model with the person's feedback and validates the whole plan", async () => {
    const { input, plan } = tenK();
    const p = new ScriptedProvider([{ output: tenKRegenerateM1(TODAY) }]);
    const r = await regenerateMilestone(p, { input, plan, milestoneKey: "M1", feedback: "I'd rather buy shoes online." });
    expect(r.ok && r.status).toBe("valid");
    const msg = p.requests[0].messages[0].content;
    expect(msg).toContain("I'd rather buy shoes online.");
    expect(msg).toContain("Not-started tasks you are replacing:");
    expect(msg).toContain("- T2 [proposed] (M1)");
  });

  it("expands an outline milestone into detailed tasks", async () => {
    const { input, plan } = tenK();
    const p = new ScriptedProvider([{ output: tenKExpandM3(TODAY) }]);
    const r = await regenerateMilestone(p, { input, plan, milestoneKey: "M3", mode: "expand" });
    if (!r.ok) throw new Error(r.message);
    expect(r.status).toBe("valid");
    const m3 = r.plan.milestones.find((m) => m.key === "M3")!;
    expect(m3.detail).toBe("detailed");
    expect(r.plan.tasks.find((x) => x.key === "M3-T1")!.prerequisites).toEqual(["T6"]);
    expect(r.analysis.criticalPath.at(-1)).toBe("M3-T2");
    expect(p.requests[0].messages[0].content).toContain('set detail to "detailed"');
  });

  it("asks again when an expansion comes back as an outline", async () => {
    const { input, plan } = tenK();
    const stillOutline = tenKPlan(TODAY).milestones[2];
    const p = new ScriptedProvider([{ output: { summary: "", milestone: stillOutline, tasks: [] } }, { output: tenKExpandM3(TODAY) }]);
    const r = await regenerateMilestone(p, { input, plan, milestoneKey: "M3", mode: "expand" });
    expect(r.meta?.attempts).toBe(2);
    expect(p.requests[1].messages.at(-1)!.content).toContain("must be returned as detailed");
  });

  it("rejects an unknown milestone", async () => {
    const { input, plan } = tenK();
    const r = await regenerateMilestone(new ScriptedProvider([]), { input, plan, milestoneKey: "M9" });
    expect(r).toMatchObject({ ok: false, reason: "not_found" });
  });
});

describe("prompt and input", () => {
  it("tells the model the criteria ids, limits and detail horizon", () => {
    const msg = buildPlannerUserMessage(planningInputSchema.parse(tenKInput(TODAY)));
    expect(msg).toContain("- G1: Run 10 km in a single run [metric: gte 10 km]");
    expect(msg).toContain("Detail horizon: 2027-01-12");
    expect(msg).toContain("2–5 milestones and no more than 30 tasks");
    expect(msg).toContain("Budget: 150 GBP");
  });

  it("builds planner input from an approved goal capture", () => {
    const sc = SCENARIOS.japan(TODAY);
    const interpretation = review(normalize(sc.output), { today: TODAY, weeklyAvailableMinutes: 300, roundsAnswered: 2, answeredFields: [] });
    const form = reviewFormSchema.parse({
      intakeId: "00000000-0000-4000-8000-000000000000",
      revision: "1",
      title: interpretation.title,
      desiredOutcome: interpretation.desiredOutcome.value ?? "x",
      motivation: interpretation.motivation.value ?? "",
      targetDate: interpretation.deadline.date ?? "",
      budgetAmount: interpretation.budget.amount?.toString() ?? "",
      budgetCurrency: interpretation.budget.currency ?? "",
      hoursPerWeek: "",
      criteria: interpretation.successCriteria.map((c) => c.description).join("\n"),
      resources: "",
      constraints: interpretation.constraints.map((c) => c.text).join("\n"),
      experience: "",
      risks: "",
      acknowledgeRisk: "on",
    });
    const approval = buildApproval({ form, interpretation, originalIntent: sc.intent, today: TODAY });
    const input = planningInputFromApproval({ approval, today: TODAY, timezone: "Asia/Tokyo", weeklyAvailableMinutes: 300 });
    expect(input.goal.successCriteria[0].id).toBe("G1");
    expect(input.goal.originalIntent).toBe(sc.intent);
    expect(input.context.hoursPerWeek).toBe(5);
  });
});

describe("analysis edge cases", () => {
  it("returns empty ordering for a cyclic plan instead of throwing", () => {
    const plan = normalizePlan(mutate(tenKPlan(TODAY), (o) => t(o, "T3").prerequisites.push("T4")));
    const a = analyzePlan(plan, planningInputSchema.parse(tenKInput(TODAY)));
    expect(a.cycles.length).toBe(1);
    expect(a.criticalPath).toEqual([]);
    expect(a.recommendedOrder).toEqual([]);
  });

  it("finalize keeps a valid plan as is", () => {
    const { input, plan } = tenK();
    expect(finalize(plan, input).plan).toBe(plan);
  });
});
