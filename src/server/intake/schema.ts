import { z } from "zod";

/**
 * Goal capture schemas.
 *
 * `interpretationOutputSchema` is what the model must return (sent to the API as a
 * structured-output JSON schema, so it avoids optional fields and refinements).
 * Every response is re-validated with `interpretationSchema`, which adds the limits
 * the app depends on, and then reviewed deterministically (review.ts) before anyone
 * sees it.
 */

/** Where a value came from: the user's words, a confident reading of them, or a default. */
export const SOURCES = ["stated", "inferred", "assumed", "unknown"] as const;
export const sourceSchema = z.enum(SOURCES);
export type Source = z.infer<typeof sourceSchema>;

export const FIELD_KEYS = [
  "desiredOutcome",
  "motivation",
  "successCriteria",
  "deadline",
  "budget",
  "availableTime",
  "existingResources",
  "constraints",
  "relevantExperience",
  "risks",
  "scope",
] as const;
export const fieldKeySchema = z.enum(FIELD_KEYS);
export type FieldKey = z.infer<typeof fieldKeySchema>;

export const FIELD_LABELS: Record<FieldKey, string> = {
  desiredOutcome: "Desired outcome",
  motivation: "Motivation",
  successCriteria: "Success criteria",
  deadline: "Target deadline",
  budget: "Budget",
  availableTime: "Available time",
  existingResources: "Existing resources",
  constraints: "Constraints",
  relevantExperience: "Relevant experience",
  risks: "Potential risks",
  scope: "Scope",
};

/** How much an unanswered question would change the plan. "minor" is never asked. */
export const MATERIALITY = ["plan_structure", "scope", "schedule", "budget", "minor"] as const;
export type Materiality = (typeof MATERIALITY)[number];

export const SCALES = ["simple_task", "project", "multi_month"] as const;
export type Scale = (typeof SCALES)[number];

const level = z.enum(["low", "medium", "high"]);

// ---------------------------------------------------------------------------
// Model output (wire) schema
// ---------------------------------------------------------------------------
const textField = z.object({ value: z.string().nullable(), source: sourceSchema });
const item = z.object({ text: z.string(), source: sourceSchema });

export const interpretationOutputSchema = z.object({
  title: z.string().describe("Short goal title in the user's language, imperative, at most 80 characters."),
  scale: z.enum(SCALES).describe("simple_task: hours to a few days. project: weeks. multi_month: months."),
  desiredOutcome: textField.describe("The concrete end state the user wants."),
  motivation: textField.describe("Why the user wants it."),
  successCriteria: z
    .array(
      z.object({
        description: z.string(),
        type: z.enum(["boolean", "metric", "artifact"]),
        metricTarget: z.number().nullable(),
        metricUnit: z.string().nullable(),
        metricComparator: z.enum(["gte", "lte", "eq"]).nullable(),
        source: sourceSchema,
      }),
    )
    .describe("1 to 5 observable checks that the outcome is achieved."),
  deadline: z.object({
    date: z.string().nullable().describe("ISO date YYYY-MM-DD resolved against today's date, or null."),
    statedAs: z.string().nullable().describe("The user's own words for the deadline, e.g. 'in 90 days'."),
    source: sourceSchema,
  }),
  budget: z.object({
    amount: z.number().nullable(),
    currency: z.string().nullable().describe("ISO 4217 code, e.g. USD."),
    statedAs: z.string().nullable(),
    source: sourceSchema,
  }),
  availableTime: z.object({
    hoursPerWeek: z.number().nullable(),
    statedAs: z.string().nullable(),
    source: sourceSchema,
  }),
  effortEstimate: z
    .object({
      lowHours: z.number().describe("Optimistic total hours of the user's own work."),
      highHours: z.number().describe("Realistic total hours of the user's own work."),
      basis: z.string().describe("One sentence on how the estimate was reached."),
    })
    .describe("Total effort for the whole goal, independent of the deadline."),
  existingResources: z.array(item),
  constraints: z.array(item),
  relevantExperience: z.array(item),
  risks: z.array(
    z.object({ description: z.string(), likelihood: level, impact: level, mitigation: z.string().nullable() }),
  ),
  assumptions: z
    .array(z.object({ field: fieldKeySchema, statement: z.string(), rationale: z.string() }))
    .describe("Every value you supplied that the user did not state, phrased so the user can correct it."),
  conflicts: z
    .array(z.object({ description: z.string(), fields: z.array(fieldKeySchema), resolution: z.string() }))
    .describe("Requirements that cannot all hold at once, with a suggested resolution."),
  ambiguity: z.object({
    isAmbiguous: z.boolean().describe("True when the words support materially different goals."),
    readings: z.array(z.string()).describe("The distinct goals the words could mean, most likely first."),
  }),
  feasibility: z.object({
    verdict: z.enum(["realistic", "ambitious", "unrealistic"]),
    reasoning: z.string(),
    suggestedDeadline: z.string().nullable().describe("ISO date that would be realistic, when the stated one is not."),
  }),
  regulatedAdvice: z.boolean().describe("True for medical, legal or financial goals that need a professional."),
  clarifyingQuestions: z.array(
    z.object({
      field: fieldKeySchema,
      question: z.string(),
      whyItMatters: z.string().describe("How the answer changes the plan."),
      materiality: z.enum(MATERIALITY),
      options: z.array(z.string()).describe("2 to 4 short likely answers; empty for open questions."),
      assumptionIfSkipped: z.string().describe("What the plan will assume if the user skips the question."),
    }),
  ),
});
export type InterpretationOutput = z.infer<typeof interpretationOutputSchema>;

// ---------------------------------------------------------------------------
// Validated interpretation (stored in goal_intakes.interpretation)
// ---------------------------------------------------------------------------
const str = (max: number) => z.string().trim().max(max);
const isoDate = z.iso.date();

const validatedText = z.object({ value: str(2000).min(1).nullable(), source: sourceSchema });
const validatedItem = z.object({ text: str(500).min(1), source: sourceSchema });

export const criterionSchema = z
  .object({
    description: str(1000).min(1),
    type: z.enum(["boolean", "metric", "artifact"]),
    metricTarget: z.number().finite().nullable(),
    metricUnit: str(40).nullable(),
    metricComparator: z.enum(["gte", "lte", "eq"]).nullable(),
    source: sourceSchema,
  })
  .refine((c) => c.type !== "metric" || (c.metricTarget !== null && c.metricComparator !== null), {
    message: "A metric criterion needs a target and comparison.",
    path: ["metricTarget"],
  });
export type Criterion = z.infer<typeof criterionSchema>;

export const questionSchema = z.object({
  id: z.string().min(1).max(40),
  field: fieldKeySchema,
  question: str(500).min(1),
  whyItMatters: str(500),
  materiality: z.enum(MATERIALITY),
  options: z.array(str(120).min(1)).max(4),
  assumptionIfSkipped: str(500).min(1),
});
export type ClarifyingQuestion = z.infer<typeof questionSchema>;

export const assumptionSchema = z.object({ field: fieldKeySchema, statement: str(500).min(1), rationale: str(500) });
export type Assumption = z.infer<typeof assumptionSchema>;

export const CHECK_KINDS = [
  "deadline_past",
  "deadline_unrealistic",
  "deadline_tight",
  "time_impossible",
  "time_exceeds_availability",
  "conflict",
  "ambiguous",
  "missing_outcome",
  "regulated",
] as const;
export const checkSchema = z.object({
  kind: z.enum(CHECK_KINDS),
  severity: z.enum(["blocker", "warning", "info"]),
  message: str(600).min(1),
  fields: z.array(fieldKeySchema),
  suggestion: str(600).nullable(),
});
export type Check = z.infer<typeof checkSchema>;

export const interpretationSchema = z.object({
  title: str(200).min(1),
  scale: z.enum(SCALES),
  desiredOutcome: validatedText,
  motivation: validatedText,
  successCriteria: z.array(criterionSchema).max(8),
  deadline: z.object({ date: isoDate.nullable(), statedAs: str(200).nullable(), source: sourceSchema }),
  budget: z.object({
    amount: z.number().finite().min(0).nullable(),
    currency: str(8).nullable(),
    statedAs: str(200).nullable(),
    source: sourceSchema,
  }),
  availableTime: z.object({
    hoursPerWeek: z.number().finite().min(0).max(168).nullable(),
    statedAs: str(200).nullable(),
    source: sourceSchema,
  }),
  effortEstimate: z
    .object({ lowHours: z.number().finite().min(0), highHours: z.number().finite().min(0), basis: str(500) })
    .refine((e) => e.highHours >= e.lowHours, { message: "highHours must be at least lowHours", path: ["highHours"] }),
  existingResources: z.array(validatedItem).max(12),
  constraints: z.array(validatedItem).max(12),
  relevantExperience: z.array(validatedItem).max(12),
  risks: z
    .array(z.object({ description: str(500).min(1), likelihood: level, impact: level, mitigation: str(500).nullable() }))
    .max(10),
  assumptions: z.array(assumptionSchema).max(20),
  conflicts: z.array(z.object({ description: str(600).min(1), fields: z.array(fieldKeySchema), resolution: str(600) })).max(10),
  ambiguity: z.object({ isAmbiguous: z.boolean(), readings: z.array(str(300).min(1)).max(5) }),
  feasibility: z.object({
    verdict: z.enum(["realistic", "ambitious", "unrealistic"]),
    reasoning: str(1000),
    suggestedDeadline: isoDate.nullable(),
  }),
  regulatedAdvice: z.boolean(),
  clarifyingQuestions: z.array(questionSchema).max(5),
  /** Deterministic findings from review.ts. */
  checks: z.array(checkSchema),
  readiness: z.enum(["needs_answers", "ready"]),
});
export type Interpretation = z.infer<typeof interpretationSchema>;

// ---------------------------------------------------------------------------
// Clarifying answers
// ---------------------------------------------------------------------------
export const answerSchema = z.object({
  questionId: z.string().min(1).max(40),
  field: fieldKeySchema,
  question: str(500).min(1),
  /** null when the user skipped; the question's assumption then applies. */
  answer: str(1000).min(1).nullable(),
  assumptionIfSkipped: str(500),
  round: z.number().int().min(1),
});
export type Answer = z.infer<typeof answerSchema>;
