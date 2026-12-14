import { describe, expect, it } from "vitest";
import { buildApproval, reviewFormSchema, type ReviewForm } from "@/server/intake/approve";
import { SCENARIOS } from "@/server/intake/fixtures";
import { addDays, normalize, review } from "@/server/intake/review";
import { AppError } from "@/server/errors";

const TODAY = "2026-12-14";
const ID = "8f7b1c2e-4b8a-4c51-9a55-3c2f5a9e0d11";

function interp(name: keyof typeof SCENARIOS, weeklyAvailableMinutes: number | null = null) {
  const sc = SCENARIOS[name](TODAY);
  return { intent: sc.intent, i: review(normalize(sc.output), { today: TODAY, weeklyAvailableMinutes, roundsAnswered: 0, answeredFields: [] }) };
}

/** The review form exactly as the page pre-fills it. */
function formFor(i: ReturnType<typeof interp>["i"], over: Record<string, string> = {}): ReviewForm {
  return reviewFormSchema.parse({
    intakeId: ID,
    revision: "1",
    title: i.title,
    desiredOutcome: i.desiredOutcome.value ?? "",
    motivation: i.motivation.value ?? "",
    targetDate: i.deadline.date ?? "",
    budgetAmount: i.budget.amount?.toString() ?? "",
    budgetCurrency: i.budget.currency ?? "",
    hoursPerWeek: i.availableTime.hoursPerWeek?.toString() ?? "",
    criteria: i.successCriteria.map((c) => c.description).join("\n"),
    resources: i.existingResources.map((x) => x.text).join("\n"),
    constraints: i.constraints.map((x) => x.text).join("\n"),
    experience: i.relevantExperience.map((x) => x.text).join("\n"),
    risks: i.risks.map((r) => r.description).join("\n"),
    ...over,
  });
}

function validationFields(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    return Object.keys((e as AppError).fieldErrors ?? {});
  }
  throw new Error("expected a validation error");
}

describe("review form", () => {
  it("parses list fields one per line, ignoring bullets and blanks", () => {
    const { i } = interp("japan");
    const f = formFor(i, { resources: "- A JR pass\n\n* Friends in Osaka\n" });
    expect(f.resources).toEqual(["A JR pass", "Friends in Osaka"]);
  });

  it("requires an outcome and at least one success criterion", () => {
    const { i } = interp("japan");
    const r = reviewFormSchema.safeParse({ ...formFor(i), intakeId: ID, revision: "1", desiredOutcome: " ", criteria: "\n" });
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((x) => x.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["desiredOutcome", "criteria"]));
  });

  it("rejects nonsense numbers", () => {
    const { i } = interp("japan");
    expect(() => formFor(i, { hoursPerWeek: "200" })).toThrow();
    expect(() => formFor(i, { budgetAmount: "lots" })).toThrow();
    expect(formFor(i, { budgetAmount: "4,000" }).budgetAmount).toBe(4000);
  });
});

describe("buildApproval", () => {
  it("approves unchanged values as-is, keeping the original words and accepted assumptions", () => {
    const { i, intent } = interp("business", 600);
    const a = buildApproval({ form: formFor(i), interpretation: i, originalIntent: intent, today: TODAY });
    expect(a.goal).toMatchObject({ title: "Start a business in 90 days", description: intent, targetDate: addDays(TODAY, 90) });
    expect(a.approved.originalIntent).toBe(intent);
    expect(a.approved.editedFields).toEqual([]);
    expect(a.approved.acceptedAssumptions.length).toBeGreaterThan(0);
    expect(a.approved.interpretation.clarifyingQuestions).toEqual([]);
    // metric typing survives the round trip through the text box
    expect(a.criteria.find((c) => c.description === "First paying customer")).toMatchObject({
      criterionType: "metric",
      metricTarget: 1,
      metricComparator: "gte",
    });
  });

  it("marks what the person changed as stated and drops assumptions about it", () => {
    const { i, intent } = interp("job", 300);
    expect(i.assumptions.some((a) => a.field === "availableTime")).toBe(true);
    const a = buildApproval({
      form: formFor(i, { hoursPerWeek: "8", criteria: "Signed offer letter\nSalary at least 10% higher" }),
      interpretation: i,
      originalIntent: intent,
      today: TODAY,
    });
    expect(a.approved.editedFields).toEqual(expect.arrayContaining(["availableTime", "successCriteria"]));
    expect(a.approved.interpretation.availableTime).toEqual({ hoursPerWeek: 8, statedAs: null, source: "stated" });
    expect(a.approved.acceptedAssumptions.some((x) => x.field === "availableTime")).toBe(false);
    expect(a.criteria).toHaveLength(2);
    expect(a.criteria[1]).toMatchObject({ description: "Salary at least 10% higher", criterionType: "boolean" });
  });

  it("refuses a target date in the past", () => {
    const { i, intent } = interp("japan");
    const fields = validationFields(() =>
      buildApproval({ form: formFor(i, { targetDate: addDays(TODAY, -1) }), interpretation: i, originalIntent: intent, today: TODAY }),
    );
    expect(fields).toEqual(["targetDate"]);
  });

  it("requires confirmation to keep an unrealistic deadline", () => {
    const { i, intent } = interp("unrealistic");
    expect(validationFields(() => buildApproval({ form: formFor(i), interpretation: i, originalIntent: intent, today: TODAY }))).toEqual([
      "acknowledgeRisk",
    ]);
    const a = buildApproval({ form: formFor(i, { acknowledgeRisk: "on" }), interpretation: i, originalIntent: intent, today: TODAY });
    expect(a.approved.acknowledgedRisk).toBe(true);
  });

  it("accepts an unrealistic goal once the person fixes the date", () => {
    const { i, intent } = interp("unrealistic");
    const a = buildApproval({
      form: formFor(i, { targetDate: addDays(TODAY, 365 * 3), hoursPerWeek: "6" }),
      interpretation: i,
      originalIntent: intent,
      today: TODAY,
    });
    expect(a.approved.acknowledgedRisk).toBe(false);
    expect(a.goal.targetDate).toBe(addDays(TODAY, 365 * 3));
  });
});
