import { z } from "zod";
import { ValidationError } from "@/server/errors";
import { assessCapacity, daysBetween, DEFAULT_HOURS_PER_WEEK } from "./review";
import type { Criterion, FieldKey, Interpretation } from "./schema";

/**
 * The review form: the user's edits to the interpretation, then the deterministic
 * checks that must hold before the goal is committed.
 */

const lines = (max: number, maxItems: number) =>
  z
    .string()
    .max(20_000)
    .default("")
    .transform((s) =>
      s
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().max(max, `Keep each line under ${max} characters.`)).max(maxItems, `Up to ${maxItems} lines.`));

const optionalNumber = (label: string, max: number) =>
  z
    .string()
    .trim()
    .default("")
    .transform((s) => (s === "" ? null : Number(s.replace(/,/g, ""))))
    .refine((n) => n === null || (Number.isFinite(n) && n >= 0 && n <= max), `${label} must be a number from 0 to ${max.toLocaleString("en-US")}.`);

export const reviewFormSchema = z.object({
  intakeId: z.uuid(),
  revision: z.coerce.number().int().min(0),
  title: z.string().trim().min(1, "Give the goal a title.").max(200, "Keep the title under 200 characters."),
  desiredOutcome: z.string().trim().min(1, "Say what you want to end up with.").max(2000),
  motivation: z.string().trim().max(2000).default(""),
  targetDate: z
    .string()
    .trim()
    .default("")
    .refine((s) => s === "" || /^\d{4}-\d{2}-\d{2}$/.test(s), "Use a full date.")
    .transform((s) => (s === "" ? null : s)),
  budgetAmount: optionalNumber("Budget", 100_000_000),
  budgetCurrency: z.string().trim().max(8).default(""),
  hoursPerWeek: optionalNumber("Hours a week", 112),
  criteria: lines(1000, 8).refine((l) => l.length > 0, "Add at least one way to tell the goal is achieved."),
  resources: lines(500, 12),
  constraints: lines(500, 12),
  experience: lines(500, 12),
  risks: lines(500, 10),
  acknowledgeRisk: z
    .string()
    .optional()
    .transform((v) => v === "on" || v === "true"),
});
export type ReviewForm = z.output<typeof reviewFormSchema>;

export interface ApprovalPayload {
  goal: { title: string; desiredOutcome: string; motivation: string | null; targetDate: string | null; description: string };
  criteria: Array<{
    description: string;
    criterionType: Criterion["type"];
    metricTarget: number | null;
    metricUnit: string | null;
    metricComparator: Criterion["metricComparator"];
  }>;
  approved: {
    originalIntent: string;
    interpretation: Interpretation;
    editedFields: FieldKey[];
    acceptedAssumptions: Interpretation["assumptions"];
    acknowledgedRisk: boolean;
  };
}

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim() === (b ?? "").trim();
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => same(x, b[i]));

/**
 * Merge the user's edits into the interpretation. Anything the user changed becomes
 * "stated"; assumptions on changed fields are dropped, the rest are accepted as-is.
 * Throws a ValidationError when a check still fails.
 */
export function buildApproval(opts: {
  form: ReviewForm;
  interpretation: Interpretation;
  originalIntent: string;
  today: string;
}): ApprovalPayload {
  const { form, originalIntent, today } = opts;
  const i = structuredClone(opts.interpretation);
  const edited = new Set<FieldKey>();

  if (!same(form.desiredOutcome, i.desiredOutcome.value)) {
    edited.add("desiredOutcome");
    i.desiredOutcome = { value: form.desiredOutcome, source: "stated" };
  }
  if (!same(form.motivation, i.motivation.value)) {
    edited.add("motivation");
    i.motivation = { value: form.motivation || null, source: form.motivation ? "stated" : "unknown" };
  }
  if (form.targetDate !== i.deadline.date) {
    edited.add("deadline");
    i.deadline = { date: form.targetDate, statedAs: null, source: form.targetDate ? "stated" : "unknown" };
  }
  if (form.budgetAmount !== i.budget.amount || (form.budgetCurrency && !same(form.budgetCurrency.toUpperCase(), i.budget.currency))) {
    edited.add("budget");
    i.budget = {
      amount: form.budgetAmount,
      currency: form.budgetCurrency ? form.budgetCurrency.toUpperCase() : i.budget.currency,
      statedAs: null,
      source: form.budgetAmount === null ? "unknown" : "stated",
    };
  }
  if (form.hoursPerWeek !== i.availableTime.hoursPerWeek) {
    edited.add("availableTime");
    i.availableTime = { hoursPerWeek: form.hoursPerWeek, statedAs: null, source: form.hoursPerWeek === null ? "unknown" : "stated" };
  }
  if (!sameList(form.criteria, i.successCriteria.map((c) => c.description))) {
    edited.add("successCriteria");
    const byText = new Map(i.successCriteria.map((c) => [c.description.toLowerCase(), c]));
    i.successCriteria = form.criteria.map(
      (description) =>
        byText.get(description.toLowerCase()) ?? {
          description,
          type: "boolean",
          metricTarget: null,
          metricUnit: null,
          metricComparator: null,
          source: "stated",
        },
    );
  }
  const listField = (key: "existingResources" | "constraints" | "relevantExperience", values: string[]) => {
    if (sameList(values, i[key].map((x) => x.text))) return;
    edited.add(key);
    const prev = new Map(i[key].map((x) => [x.text.toLowerCase(), x]));
    i[key] = values.map((text) => prev.get(text.toLowerCase()) ?? { text, source: "stated" as const });
  };
  listField("existingResources", form.resources);
  listField("constraints", form.constraints);
  listField("relevantExperience", form.experience);
  if (!sameList(form.risks, i.risks.map((r) => r.description))) {
    edited.add("risks");
    const prev = new Map(i.risks.map((r) => [r.description.toLowerCase(), r]));
    i.risks = form.risks.map(
      (description) => prev.get(description.toLowerCase()) ?? { description, likelihood: "medium", impact: "medium", mitigation: null },
    );
  }
  i.title = form.title;

  // --- Checks that must hold on the edited values. ----------------------------------
  const errors: Record<string, string[]> = {};
  if (form.targetDate && daysBetween(today, form.targetDate) < 0) {
    errors.targetDate = ["The target date has passed. Pick a date in the future, or leave it empty."];
  }
  let unrealistic = false;
  if (form.targetDate && !errors.targetDate) {
    const cap = assessCapacity({
      today,
      deadline: form.targetDate,
      hoursPerWeek: form.hoursPerWeek ?? DEFAULT_HOURS_PER_WEEK,
      lowHours: i.effortEstimate.lowHours,
      highHours: i.effortEstimate.highHours,
    });
    unrealistic = cap.verdict === "unrealistic";
  }
  if (unrealistic && !form.acknowledgeRisk) {
    errors.acknowledgeRisk = [
      "This deadline doesn't fit the time you have. Change the date or hours, or confirm you want to keep it anyway.",
    ];
  }
  if (Object.keys(errors).length) throw ValidationError("Please fix the highlighted fields.", errors);

  // Assumptions on fields the user rewrote no longer apply.
  const acceptedAssumptions = i.assumptions.filter((a) => !edited.has(a.field));
  i.assumptions = acceptedAssumptions;
  i.clarifyingQuestions = [];
  i.readiness = "ready";

  return {
    goal: {
      title: form.title,
      desiredOutcome: form.desiredOutcome,
      motivation: form.motivation || null,
      targetDate: form.targetDate,
      description: originalIntent,
    },
    criteria: i.successCriteria.map((c) => ({
      description: c.description,
      criterionType: c.type,
      metricTarget: c.type === "metric" ? c.metricTarget : null,
      metricUnit: c.type === "metric" ? c.metricUnit : null,
      metricComparator: c.type === "metric" ? c.metricComparator : null,
    })),
    approved: {
      originalIntent,
      interpretation: i,
      editedFields: [...edited],
      acceptedAssumptions,
      acknowledgedRisk: unrealistic && form.acknowledgeRisk,
    },
  };
}
