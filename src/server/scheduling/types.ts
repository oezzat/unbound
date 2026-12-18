import { z } from "zod";
import { isValidTimeZone } from "./time";

/**
 * Inputs and outputs of the deterministic scheduling engine. The engine is a pure
 * function of `SchedulingInput`: the same input always yields the same result, and
 * it never reads the clock (`now` is part of the input).
 */

const instant = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();
const clock = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);
const id = z.string().min(1).max(64);

export const TASK_STATUSES = ["draft", "ready", "scheduled", "in_progress", "awaiting_review", "done", "cancelled"] as const;
export const EXECUTION_OWNERS = ["human", "ai", "collaborative"] as const;

export const schedulingConfigSchema = z.object({
  /** Estimate used when a task has none (PRD FS-SCH-1); such tasks are flagged rough. */
  defaultEstimateMinutes: z.number().int().min(5).max(480).default(30),
  /** Review block for an `ai` task with no human estimate (PRD FR-SCH-4). */
  defaultReviewMinutes: z.number().int().min(5).max(240).default(15),
  /** Contingency added to every human estimate before it is placed (0.1 = +10%). */
  contingencyPct: z.number().min(0).max(1).default(0.1),
  /**
   * Buffer kept free before a committed goal deadline, as a share of the goal's
   * remaining work, at least `minGoalBufferMinutes` of working time.
   */
  goalBufferPct: z.number().min(0).max(1).default(0.15),
  minGoalBufferMinutes: z.number().int().min(0).max(10_080).default(60),
  /** Extra working time between a task's planned finish and its recommended deadline, as a share of its work. */
  taskDeadlineBufferPct: z.number().min(0).max(2).default(0.25),
  /** Smallest block worth scheduling; smaller remainders of a free slot are skipped. */
  minBlockMinutes: z.number().int().min(5).max(120).default(20),
  /** Most time one task takes in a single day, so long tasks spread out. */
  maxTaskMinutesPerDay: z.number().int().min(15).max(1440).default(240),
  /** Remaining time assumed for in-progress work that has used up its estimate. */
  overrunMinutes: z.number().int().min(5).max(240).default(15),
  /** A deadline-bound task with less slack than this (working minutes) is at risk. */
  atRiskSlackMinutes: z.number().int().min(0).max(10_080).default(120),
  /** How far ahead to place work, in days. */
  horizonDays: z.number().int().min(7).max(730).default(365),
  /** Block boundaries are rounded to this many minutes. */
  granularityMinutes: z.number().int().min(1).max(60).default(5),
});
export type SchedulingConfig = z.output<typeof schedulingConfigSchema>;

export const availabilitySchema = z.object({
  /** Weekly recurring windows in local time. Empty → working hours on working days. */
  windows: z
    .array(z.object({ dayOfWeek: z.number().int().min(0).max(6), start: clock, end: clock }))
    .max(100)
    .default([]),
  /** Local working hours; the fallback when there are no windows. */
  workingHours: z.object({ start: clock, end: clock }).nullable().default(null),
  /** Days the fallback working hours apply to (0 = Sunday). */
  workingDays: z.array(z.number().int().min(0).max(6)).default([1, 2, 3, 4, 5]),
  /** Dated changes: `unavailable` removes time (a day off), `extra` adds it. */
  exceptions: z
    .array(z.object({ startsAt: instant, endsAt: instant, kind: z.enum(["unavailable", "extra"]) }))
    .max(1000)
    .default([]),
  /** Existing commitments (meetings, appointments): time that is already taken. */
  commitments: z.array(z.object({ startsAt: instant, endsAt: instant, title: z.string().max(200).nullable().default(null) })).max(5000).default([]),
  /** Time a week the person gives their goals; null = no weekly cap. */
  weeklyMinutes: z.number().int().min(0).max(10_080).nullable().default(null),
  /** Most of each day's available time that may be filled (PRD FR-SCH-1, default 80%). */
  maxDailyLoadPct: z.number().int().min(10).max(100).default(80),
  weekStartsOn: z.number().int().min(0).max(6).default(1),
});
export type Availability = z.output<typeof availabilitySchema>;

export const goalInputSchema = z.object({
  id,
  title: z.string().max(200),
  /** The committed deadline: a local date, inclusive. The engine never changes it. */
  deadline: isoDate.nullable(),
  priority: z.number().int().min(1).max(5).default(3),
});

export const milestoneInputSchema = z.object({
  id,
  goalId: id,
  title: z.string().max(200),
  targetDate: isoDate.nullable(),
  /** A locked target is a constraint; an unlocked one is a recommendation the engine may revise. */
  locked: z.boolean().default(false),
  position: z.number().int().default(0),
});

export const taskInputSchema = z.object({
  id,
  title: z.string().max(300),
  goalId: id.nullable().default(null),
  milestoneId: id.nullable().default(null),
  parentId: id.nullable().default(null),
  status: z.enum(TASK_STATUSES),
  executionOwner: z.enum(EXECUTION_OWNERS).default("human"),
  /** 1 = highest. */
  priority: z.number().int().min(1).max(5).default(3),
  humanMinutes: z.number().int().min(0).nullable().default(null),
  aiMinutes: z.number().int().min(0).nullable().default(null),
  /** Human work already done (finished blocks); the rest is still to place. */
  doneHumanMinutes: z.number().int().min(0).default(0),
  /** External waiting period after this task finishes before its successors can start (e.g. a reply). */
  waitMinutes: z.number().int().min(0).default(0),
  /** Earliest start (manual override). */
  startAt: instant.nullable().default(null),
  dueAt: instant.nullable().default(null),
  /** A locked deadline is a hard constraint; an unlocked one is recalculated. */
  dueLocked: z.boolean().default(false),
  completedAt: instant.nullable().default(null),
  /** For ai/collaborative work: when the agent started, and whether its phase is finished. */
  agentStartedAt: instant.nullable().default(null),
  agentDone: z.boolean().default(false),
  predecessors: z.array(id).default([]),
});

export const pinSchema = z.object({
  taskId: id,
  startsAt: instant,
  endsAt: instant,
  blockType: z.enum(["work", "review"]).default("work"),
});

export const schedulingInputSchema = z.object({
  now: instant,
  timezone: z.string().refine(isValidTimeZone, "Unknown time zone"),
  availability: availabilitySchema,
  goals: z.array(goalInputSchema).default([]),
  milestones: z.array(milestoneInputSchema).default([]),
  tasks: z.array(taskInputSchema).max(2000),
  /** Manually placed blocks. They are fixed: the engine schedules around them. */
  pins: z.array(pinSchema).default([]),
  config: schedulingConfigSchema.partial().default({}),
});
export type SchedulingInput = z.output<typeof schedulingInputSchema>;
export type SchedulingInputDraft = z.input<typeof schedulingInputSchema>;
export type TaskInput = SchedulingInput["tasks"][number];
export type GoalInput = SchedulingInput["goals"][number];
export type MilestoneInput = SchedulingInput["milestones"][number];

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------
export type Risk = "on_track" | "at_risk" | "late";

export interface ScheduledBlock {
  taskId: string;
  startsAt: string;
  endsAt: string;
  /** The person's local date the block falls on. */
  date: string;
  blockType: "work" | "review";
  pinned: boolean;
}

export type TaskScheduleState = "done" | "cancelled" | "scheduled" | "agent_only" | "unschedulable" | "excluded";

export interface TaskPlan {
  taskId: string;
  state: TaskScheduleState;
  /** When every predecessor (and its waiting period) is out of the way. */
  readyAt: string | null;
  /** Agent phase, for ai/collaborative work not yet finished by the agent. */
  agentStartsAt: string | null;
  agentFinishesAt: string | null;
  plannedStart: string | null;
  plannedFinish: string | null;
  /** When successors may start: planned finish plus the external waiting period. */
  releasesAt: string | null;
  /** Latest finish that still meets every locked deadline downstream (null = unconstrained). */
  latestFinish: string | null;
  /** The deadline the engine recommends: a locked one is kept as is. */
  recommendedDueAt: string | null;
  dueLocked: boolean;
  /** Working minutes between planned finish and latest finish; negative = late. */
  slackMinutes: number | null;
  critical: boolean;
  overdue: boolean;
  risk: Risk | null;
  scheduledMinutes: number;
  unscheduledMinutes: number;
  /** Unfinished predecessors (the task is blocked until they're done). */
  blockedBy: string[];
  roughEstimate: boolean;
}

export interface MilestonePlan {
  milestoneId: string;
  goalId: string;
  plannedFinish: string | null;
  targetDate: string | null;
  recommendedTargetDate: string | null;
  locked: boolean;
  risk: Risk;
}

export type ThreatReason = "late" | "overdue" | "low_slack" | "unschedulable" | "locked_deadline_missed";

export interface Threat {
  taskId: string;
  reason: ThreatReason;
  slackMinutes: number | null;
  critical: boolean;
}

export type Alternative =
  | { kind: "increase_time"; extraMinutesPerWeek: number; projectedFinish: string; feasible: true }
  | { kind: "reduce_scope"; dropTaskIds: string[]; savedMinutes: number; projectedFinish: string; feasible: true }
  | { kind: "extend_deadline"; newDeadline: string; extraDays: number; feasible: true }
  | { kind: "increase_time_unavailable"; reason: "availability_windows_full"; feasible: false };

export type GoalStatus = "on_track" | "at_risk" | "infeasible" | "no_deadline" | "done";

export interface GoalPlan {
  goalId: string;
  /** Always the input deadline: the engine never moves a committed deadline. */
  deadline: string | null;
  projectedFinish: string | null;
  /** The latest planned finish that keeps the safety buffer intact. */
  bufferStartsAt: string | null;
  status: GoalStatus;
  /** Working minutes the plan runs past the deadline (0 if it fits). */
  shortfallMinutes: number;
  remainingMinutes: number;
  criticalPath: string[];
  threats: Threat[];
  alternatives: Alternative[];
}

export type IssueCode =
  | "dependency_cycle"
  | "unknown_predecessor"
  | "pin_before_ready"
  | "pin_conflict"
  | "no_availability"
  | "beyond_horizon"
  | "locked_deadline_infeasible";

export interface Issue {
  code: IssueCode;
  taskIds: string[];
  message: string;
}

/** A change the engine recommends but must not apply without the person's approval. */
export interface Proposal {
  kind: "milestone_target_date";
  milestoneId: string;
  from: string | null;
  to: string;
  requiresApproval: boolean;
}

export interface ScheduleResult {
  generatedAt: string;
  timezone: string;
  inputHash: string;
  blocks: ScheduledBlock[];
  tasks: Record<string, TaskPlan>;
  milestones: MilestonePlan[];
  goals: GoalPlan[];
  issues: Issue[];
  proposals: Proposal[];
}
