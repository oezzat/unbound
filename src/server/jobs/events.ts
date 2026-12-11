import { z } from "zod";

/** Versioned, typed event catalogue (docs/ARCHITECTURE.md §6.2). */
export const eventSchemas = {
  "user/onboarding.completed": z.object({
    userId: z.uuid(),
    objectiveCount: z.number().int().min(0).max(5),
  }),
} as const;

export type EventName = keyof typeof eventSchemas;
export type EventPayload<N extends EventName> = { name: N; data: z.infer<(typeof eventSchemas)[N]> };
