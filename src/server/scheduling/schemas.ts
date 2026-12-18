import { z } from "zod";

/** Manual overrides (docs/ARCHITECTURE.md §6.1 Scheduling actions). */
export const pinBlockSchema = z
  .object({
    taskId: z.uuid(),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    blockType: z.enum(["work", "review"]).default("work"),
  })
  .refine((v) => Date.parse(v.endsAt) > Date.parse(v.startsAt), { message: "The block must end after it starts.", path: ["endsAt"] })
  .refine((v) => Date.parse(v.endsAt) - Date.parse(v.startsAt) <= 12 * 3_600_000, { message: "A block can be at most 12 hours.", path: ["endsAt"] });

export const unpinBlockSchema = z.object({ blockId: z.uuid() });

export const taskDeadlineSchema = z.object({
  taskId: z.uuid(),
  version: z.coerce.number().int().min(1),
  /** null unlocks: the scheduler keeps the deadline realistic again. */
  dueAt: z.iso.datetime({ offset: true }).nullable(),
});

export const milestoneDateSchema = z.object({
  milestoneId: z.uuid(),
  version: z.coerce.number().int().min(1),
  /** null unlocks. */
  targetDate: z.iso.date().nullable(),
});

export const deferTaskSchema = z.object({
  taskId: z.uuid(),
  version: z.coerce.number().int().min(1),
  until: z.iso.datetime({ offset: true }).nullable(),
});
