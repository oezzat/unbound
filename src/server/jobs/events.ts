import { z } from "zod";

/** Versioned, typed event catalogue (docs/ARCHITECTURE.md §6.2). */
export const eventSchemas = {
  "user/onboarding.completed": z.object({
    userId: z.uuid(),
    objectiveCount: z.number().int().min(0).max(5),
  }),
  /**
   * Anything that changes what the scheduler sees: a task, dependency, estimate,
   * availability or pin changed, a task was completed or missed, or the day rolled
   * over. Debounced per user; the last state wins (PRD FS-SCH-2).
   */
  "schedule/requested": z.object({
    userId: z.uuid(),
    reason: z.enum([
      "task_changed",
      "task_completed",
      "dependency_changed",
      "availability_changed",
      "pin_changed",
      "plan_applied",
      "day_rollover",
      "deadline_missed",
      "manual",
    ]),
  }),
} as const;

export type EventName = keyof typeof eventSchemas;
export type EventPayload<N extends EventName> = { name: N; data: z.infer<(typeof eventSchemas)[N]> };
