import { z } from "zod";
import { EXECUTION_OWNERS, TASK_KINDS } from "./types";

const isoDate = z.iso.date();
const isoDateTime = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().max(max);

export const createGoalSchema = z.object({
  title: text(200).min(1, "Give the goal a title."),
  description: text(5000).optional(),
  desiredOutcome: text(2000).optional(),
  motivation: text(2000).optional(),
  targetDate: isoDate.optional(),
  priority: z.number().int().min(1).max(5).default(3),
  source: z.enum(["onboarding", "manual"]).default("manual"),
});
export type CreateGoalInput = z.input<typeof createGoalSchema>;

export const updateGoalSchema = createGoalSchema.omit({ source: true }).partial();
export type UpdateGoalInput = z.input<typeof updateGoalSchema>;

export const createMilestoneSchema = z.object({
  goalId: z.uuid(),
  title: text(200).min(1, "Give the milestone a title."),
  description: text(5000).optional(),
  targetDate: isoDate.optional(),
  position: z.number().int().min(0).optional(),
});
export type CreateMilestoneInput = z.input<typeof createMilestoneSchema>;

export const researchRequirementsSchema = z.object({
  question: text(2000).min(1),
  output_spec: text(2000).optional(),
  depth: z.enum(["quick", "standard", "deep"]).default("standard"),
});

export const createTaskSchema = z
  .object({
    goalId: z.uuid().optional(),
    milestoneId: z.uuid().optional(),
    parentTaskId: z.uuid().optional(),
    title: text(300).min(1, "Give the task a title."),
    description: text(10000).optional(),
    desiredOutcome: text(2000).optional(),
    definitionOfDone: text(2000).optional(),
    kind: z.enum(TASK_KINDS).default("action"),
    executionOwner: z.enum(EXECUTION_OWNERS).default("human"),
    priority: z.number().int().min(1).max(5).default(3),
    estimatedHumanMinutes: z.number().int().min(0).max(100000).optional(),
    estimatedAiMinutes: z.number().int().min(0).max(100000).optional(),
    startAt: isoDateTime.optional(),
    dueAt: isoDateTime.optional(),
    researchRequired: z.boolean().default(false),
    researchRequirements: researchRequirementsSchema.optional(),
    energy: z.enum(["low", "medium", "high"]).default("medium"),
  })
  .refine((t) => !t.milestoneId || t.goalId, { path: ["milestoneId"], message: "A milestone task needs its goal." })
  .refine((t) => !t.startAt || !t.dueAt || new Date(t.dueAt) >= new Date(t.startAt), {
    path: ["dueAt"],
    message: "The due date must be after the start date.",
  });
export type CreateTaskInput = z.input<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({
    title: text(300).min(1),
    description: text(10000).nullable(),
    desiredOutcome: text(2000).nullable(),
    definitionOfDone: text(2000).nullable(),
    kind: z.enum(TASK_KINDS),
    executionOwner: z.enum(EXECUTION_OWNERS),
    priority: z.number().int().min(1).max(5),
    estimatedHumanMinutes: z.number().int().min(0).max(100000).nullable(),
    estimatedAiMinutes: z.number().int().min(0).max(100000).nullable(),
    startAt: isoDateTime.nullable(),
    dueAt: isoDateTime.nullable(),
    researchRequired: z.boolean(),
    researchRequirements: researchRequirementsSchema.nullable(),
    energy: z.enum(["low", "medium", "high"]),
    milestoneId: z.uuid().nullable(),
  })
  .partial();
export type UpdateTaskInput = z.input<typeof updateTaskSchema>;

export const createCriterionSchema = z
  .object({
    scope: z.enum(["goal", "milestone", "task"]),
    parentId: z.uuid(),
    description: text(1000).min(1, "Describe the criterion."),
    criterionType: z.enum(["boolean", "metric", "artifact"]).default("boolean"),
    metricTarget: z.number().optional(),
    metricUnit: text(40).optional(),
    metricComparator: z.enum(["gte", "lte", "eq"]).optional(),
    verificationMethod: z.enum(["self_attest", "evidence", "metric", "ai_assisted"]).default("self_attest"),
    required: z.boolean().default(true),
  })
  .refine((c) => c.criterionType !== "metric" || (c.metricTarget !== undefined && c.metricComparator), {
    path: ["metricTarget"],
    message: "A metric criterion needs a target and comparison.",
  })
  .refine((c) => c.verificationMethod !== "metric" || c.criterionType === "metric", {
    path: ["verificationMethod"],
    message: "Metric verification needs a metric criterion.",
  });
export type CreateCriterionInput = z.input<typeof createCriterionSchema>;

export const submitEvidenceSchema = z.discriminatedUnion("evidenceType", [
  z.object({ evidenceType: z.literal("note"), criterionId: z.uuid(), taskId: z.uuid().optional(), note: text(10000).min(1) }),
  z.object({
    evidenceType: z.literal("link"),
    criterionId: z.uuid(),
    taskId: z.uuid().optional(),
    url: z.url({ protocol: /^https?$/ }).max(2048),
    urlTitle: text(300).optional(),
  }),
  z.object({ evidenceType: z.literal("metric"), criterionId: z.uuid(), taskId: z.uuid().optional(), metricValue: z.number() }),
  z.object({ evidenceType: z.literal("file"), criterionId: z.uuid(), taskId: z.uuid().optional(), storagePath: z.string().min(38).max(1024) }),
  z.object({ evidenceType: z.literal("artifact"), criterionId: z.uuid(), taskId: z.uuid().optional(), taskArtifactId: z.uuid() }),
]);
export type SubmitEvidenceInput = z.input<typeof submitEvidenceSchema>;
