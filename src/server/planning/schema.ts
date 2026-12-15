import { z } from "zod";

/**
 * Goal decomposition: the planner's input, the model's output (wire) schema, and the
 * validated plan the rest of the app works with.
 *
 * The wire schema is sent to the model as a structured-output JSON schema, so it has
 * no optional fields and no refinements; limits live in `planSchema`, and the
 * semantic rules (dependencies, dates, alignment, sizing) live in validate.ts.
 */

// ---------------------------------------------------------------------------
// Shared vocabularies
// ---------------------------------------------------------------------------
export const SCALES = ["simple_task", "project", "multi_month"] as const;
export type Scale = (typeof SCALES)[number];

export const TASK_KINDS = ["action", "research", "draft", "review"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** human: the person does it. ai: UNBOUND's agent does it, the person reviews. collaborative: the agent prepares, the person finishes. */
export const OWNERS = ["human", "ai", "collaborative"] as const;
export type ExecutionOwner = (typeof OWNERS)[number];

/** What the AI can actually do in this release (docs/AGENT_DESIGN.md §6): research and drafting. */
export const AI_CAPABLE_KINDS: readonly TaskKind[] = ["research", "draft"];

export const RESOURCE_TYPES = ["tool", "money", "access", "information", "person", "place", "document"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];
/** Resources an agent can never use on the person's behalf. */
export const HUMAN_ONLY_RESOURCES: readonly ResourceType[] = ["money", "person", "place"];

/** have: the person already has it. acquire_in_plan: a task in this plan obtains it. external: outside the plan's control (e.g. a third party's response). */
export const RESOURCE_STATUSES = ["have", "acquire_in_plan", "external"] as const;

export const VERIFICATION_METHODS = ["self_attest", "evidence", "metric", "ai_assisted"] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

export const TASK_FLAGS = ["professional_consult", "decision_point", "quick_win"] as const;
export type TaskFlag = (typeof TASK_FLAGS)[number];

export const DETAIL_LEVELS = ["detailed", "outline"] as const;
export type DetailLevel = (typeof DETAIL_LEVELS)[number];

const level = z.enum(["low", "medium", "high"]);
const comparator = z.enum(["gte", "lte", "eq"]);

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const str = (max: number) => z.string().trim().max(max);
const isoDate = z.iso.date();

export const goalCriterionInputSchema = z.object({
  /** Stable key the plan refers to, e.g. "G1". */
  id: z.string().min(1).max(20),
  description: str(1000).min(1),
  type: z.enum(["boolean", "metric", "artifact"]),
  metricTarget: z.number().finite().nullable().default(null),
  metricUnit: str(40).nullable().default(null),
  metricComparator: comparator.nullable().default(null),
});
export type GoalCriterionInput = z.infer<typeof goalCriterionInputSchema>;

export const planningInputSchema = z.object({
  /** Today in the person's time zone. */
  today: isoDate,
  goal: z.object({
    title: str(200).min(1),
    desiredOutcome: str(2000).min(1),
    motivation: str(2000).nullable().default(null),
    targetDate: isoDate.nullable(),
    scale: z.enum(SCALES),
    successCriteria: z.array(goalCriterionInputSchema).min(1).max(8),
    regulatedAdvice: z.boolean().default(false),
    /** The person's own words, kept for alignment. */
    originalIntent: str(2000).nullable().default(null),
  }),
  context: z.object({
    timezone: z.string().min(1).max(64),
    /** Hours a week the person can give this goal; null when unknown (a default applies). */
    hoursPerWeek: z.number().finite().min(0).max(112).nullable(),
    communicationStyle: str(200).nullable().default(null),
    experience: z.array(str(500).min(1)).max(12).default([]),
    /** Total effort from goal capture, when known. */
    effortEstimate: z.object({ lowHours: z.number().min(0), highHours: z.number().min(0) }).nullable().default(null),
  }),
  constraints: z.array(str(500).min(1)).max(12).default([]),
  resources: z.object({
    existing: z.array(str(500).min(1)).max(12).default([]),
    budget: z.object({ amount: z.number().finite().min(0), currency: str(8).min(1) }).nullable().default(null),
  }),
  assumptions: z.array(str(500).min(1)).max(20).default([]),
  risks: z.array(str(500).min(1)).max(10).default([]),
  /** The person acknowledged at goal capture that the deadline may not fit. */
  acknowledgedDeadlineRisk: z.boolean().default(false),
});
export type PlanningInput = z.output<typeof planningInputSchema>;
export type PlanningInputDraft = z.input<typeof planningInputSchema>;

// ---------------------------------------------------------------------------
// Model output (wire) schema
// ---------------------------------------------------------------------------
const wireCriterion = z.object({
  key: z.string().describe("Unique within the plan, e.g. 'M1-C1'."),
  description: z.string(),
  type: z.enum(["boolean", "metric", "artifact"]),
  metricTarget: z.number().nullable(),
  metricUnit: z.string().nullable(),
  metricComparator: comparator.nullable(),
  verificationMethod: z.enum(VERIFICATION_METHODS),
});

const wireMilestone = z.object({
  key: z.string().describe("Unique key, e.g. 'M1'. Milestones are listed in order."),
  title: z.string().describe("Outcome-style title: the state reached, not an activity."),
  purpose: z.string().describe("Why this checkpoint matters for the goal."),
  targetDate: z.string().describe("ISO date YYYY-MM-DD."),
  detail: z.enum(DETAIL_LEVELS).describe("detailed: full tasks now. outline: high-level until more is known."),
  supportsCriteria: z.array(z.string()).describe("Goal success-criterion ids this milestone moves forward, e.g. ['G1']."),
  completionCriteria: z.array(wireCriterion).describe("1 to 3 observable checks that the milestone is reached."),
  outline: z
    .object({
      estimatedHoursLow: z.number(),
      estimatedHoursHigh: z.number(),
      scope: z.string().describe("What this milestone will involve, in two or three sentences."),
      openQuestions: z.array(z.string()).describe("What must be learned before it can be planned in detail."),
      expandWhen: z.string().describe("The event or date after which to plan it in detail."),
    })
    .nullable()
    .describe("Required for outline milestones; null for detailed ones."),
});

const wireTask = z.object({
  key: z.string().describe("Unique key, e.g. 'T1'."),
  milestoneKey: z.string(),
  parentKey: z.string().nullable().describe("Key of the parent task when this is a subtask (one level only)."),
  title: z.string().describe("Starts with a verb; specific enough to act on without rereading the plan."),
  purpose: z.string().describe("Why this task exists: what it unlocks or which risk it removes."),
  expectedOutcome: z.string().describe("What exists or is different when it is finished."),
  definitionOfDone: z.string().describe("Observable conditions a reviewer could check without asking."),
  kind: z.enum(TASK_KINDS),
  executionOwner: z.enum(OWNERS),
  ownerRationale: z.string().describe("One sentence on why this owner."),
  aiContribution: z.string().nullable().describe("For ai or collaborative tasks: exactly what the agent produces."),
  effort: z.object({
    humanMinutes: z.number().describe("The person's focused minutes per occurrence (for ai tasks: review time)."),
    aiMinutes: z.number().describe("Agent working minutes; 0 for human tasks."),
    waitDays: z.number().describe("Calendar days of waiting that need no work (processing, delivery, replies); 0 if none."),
    confidence: level,
  }),
  repeat: z
    .object({ count: z.number().describe("Total occurrences."), perWeek: z.number().describe("Occurrences per week.") })
    .nullable()
    .describe("For a session repeated on a cadence (training runs, practice). Null for one-off tasks."),
  requiredResources: z.array(
    z.object({
      name: z.string(),
      type: z.enum(RESOURCE_TYPES),
      status: z.enum(RESOURCE_STATUSES),
      acquiredBy: z.string().nullable().describe("Task key that obtains it when status is acquire_in_plan."),
      costAmount: z.number().nullable(),
    }),
  ),
  research: z
    .object({
      question: z.string(),
      outputSpec: z.string().describe("The shape of the answer the person needs."),
      depth: z.enum(["quick", "standard", "deep"]),
    })
    .nullable()
    .describe("Set when the task cannot be done well without researching first."),
  prerequisites: z.array(z.string()).describe("Keys of tasks in this plan that must be finished first."),
  externalPrerequisites: z.array(z.string()).describe("Conditions outside the plan that must hold first."),
  verification: z.object({
    method: z.enum(VERIFICATION_METHODS),
    evidence: z.string().describe("What the person submits or what is checked."),
  }),
  blockers: z.array(z.object({ description: z.string(), likelihood: level, mitigation: z.string() })),
  delivers: z.array(z.string()).describe("Milestone criterion keys or goal criterion ids this task satisfies."),
  reducesUncertainty: z.boolean().describe("True when doing it early removes a major unknown or risk."),
  flags: z.array(z.enum(TASK_FLAGS)),
  priority: z.number().describe("1 (highest) to 5."),
  energy: level,
  dueDate: z.string().nullable().describe("ISO date. Required for tasks in detailed milestones."),
});

export const planOutputSchema = z.object({
  summary: z.string().describe("Two or three sentences on the approach."),
  assumptions: z.array(z.string()),
  milestones: z.array(wireMilestone),
  tasks: z.array(wireTask),
});
export type PlanOutput = z.infer<typeof planOutputSchema>;
export type MilestoneOutput = PlanOutput["milestones"][number];
export type TaskOutput = PlanOutput["tasks"][number];

/** Regenerating one milestone: the milestone and its tasks only. */
export const milestoneRegenerationOutputSchema = z.object({
  summary: z.string().describe("What changed and why, in one or two sentences."),
  milestone: wireMilestone,
  tasks: z.array(
    wireTask.extend({
      replaces: z.array(z.string()).describe("Keys of earlier not-started tasks in this milestone that this task supersedes."),
    }),
  ),
});
export type MilestoneRegenerationOutput = z.infer<typeof milestoneRegenerationOutputSchema>;

// ---------------------------------------------------------------------------
// Validated plan
// ---------------------------------------------------------------------------
/** Progress of a task once the plan is in use. "proposed" for anything not yet applied. */
export const TASK_PROGRESS = ["proposed", "not_started", "in_progress", "awaiting_review", "done", "cancelled"] as const;
export type TaskProgress = (typeof TASK_PROGRESS)[number];
/** Work that exists in the world and must survive regeneration. */
export const PRESERVED_PROGRESS: readonly TaskProgress[] = ["in_progress", "awaiting_review", "done"];

const key = z.string().trim().min(1).max(40);

export const criterionSchema = z.object({
  key,
  description: str(1000).min(1),
  type: z.enum(["boolean", "metric", "artifact"]),
  metricTarget: z.number().finite().nullable(),
  metricUnit: str(40).nullable(),
  metricComparator: comparator.nullable(),
  verificationMethod: z.enum(VERIFICATION_METHODS),
});
export type PlanCriterion = z.infer<typeof criterionSchema>;

export const milestoneSchema = z.object({
  key,
  title: str(200).min(1),
  purpose: str(1000),
  targetDate: isoDate,
  detail: z.enum(DETAIL_LEVELS),
  supportsCriteria: z.array(key).max(8),
  completionCriteria: z.array(criterionSchema).max(5),
  outline: z
    .object({
      estimatedHoursLow: z.number().finite().min(0),
      estimatedHoursHigh: z.number().finite().min(0),
      scope: str(1500),
      openQuestions: z.array(str(500).min(1)).max(8),
      expandWhen: str(500),
    })
    .nullable(),
});
export type PlanMilestone = z.infer<typeof milestoneSchema>;

export const taskSchema = z.object({
  key,
  milestoneKey: key,
  parentKey: key.nullable(),
  title: str(300).min(1),
  purpose: str(1000).min(1),
  expectedOutcome: str(2000).min(1),
  definitionOfDone: str(2000).min(1),
  kind: z.enum(TASK_KINDS),
  executionOwner: z.enum(OWNERS),
  ownerRationale: str(500),
  aiContribution: str(1000).nullable(),
  effort: z.object({
    humanMinutes: z.number().int().min(0).max(100_000),
    aiMinutes: z.number().int().min(0).max(100_000),
    waitDays: z.number().min(0).max(365),
    confidence: level,
  }),
  repeat: z.object({ count: z.number().int().min(1).max(365), perWeek: z.number().min(0.1).max(14) }).nullable(),
  requiredResources: z
    .array(
      z.object({
        name: str(200).min(1),
        type: z.enum(RESOURCE_TYPES),
        status: z.enum(RESOURCE_STATUSES),
        acquiredBy: key.nullable(),
        costAmount: z.number().finite().min(0).nullable(),
      }),
    )
    .max(12),
  research: z
    .object({ question: str(2000).min(1), outputSpec: str(1000), depth: z.enum(["quick", "standard", "deep"]) })
    .nullable(),
  prerequisites: z.array(key).max(20),
  externalPrerequisites: z.array(str(500).min(1)).max(8),
  verification: z.object({ method: z.enum(VERIFICATION_METHODS), evidence: str(1000) }),
  blockers: z.array(z.object({ description: str(500).min(1), likelihood: level, mitigation: str(500) })).max(6),
  delivers: z.array(key).max(8),
  reducesUncertainty: z.boolean(),
  flags: z.array(z.enum(TASK_FLAGS)).max(3),
  priority: z.number().int().min(1).max(5),
  energy: level,
  dueDate: isoDate.nullable(),
  progress: z.enum(TASK_PROGRESS),
});
export type PlanTask = z.infer<typeof taskSchema>;

export const planSchema = z.object({
  summary: str(2000),
  assumptions: z.array(str(500).min(1)).max(20),
  milestones: z.array(milestoneSchema).min(1).max(8),
  tasks: z.array(taskSchema).max(60),
});
export type Plan = z.infer<typeof planSchema>;
