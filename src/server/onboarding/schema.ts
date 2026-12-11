import { z } from "zod";

export const COMMUNICATION_STYLES = ["concise", "detailed", "encouraging", "direct"] as const;
export type CommunicationStyle = (typeof COMMUNICATION_STYLES)[number];

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour).");

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length > 0;
  } catch {
    return false;
  }
}

export function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

export const onboardingSchema = z
  .object({
    displayName: z.string().trim().max(100).optional().default(""),
    timezone: z.string().trim().refine(isValidTimezone, "Choose a valid time zone."),
    workingHoursStart: time,
    workingHoursEnd: time,
    workingDays: z
      .array(z.coerce.number().int().min(0).max(6))
      .min(1, "Pick at least one day.")
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    weeklyAvailableHours: z.coerce
      .number({ error: "Enter a number of hours." })
      .min(1, "Plan for at least 1 hour a week.")
      .max(100, "That's more than 100 hours a week."),
    communicationStyle: z.enum(COMMUNICATION_STYLES, { error: "Pick how you'd like me to talk to you." }),
    objectives: z
      .array(z.string().trim().max(200, "Keep each objective under 200 characters."))
      .transform((list) => list.filter((o) => o.length > 0))
      .pipe(z.array(z.string()).min(1, "Add at least one objective.").max(5, "Add up to 5 objectives.")),
  })
  .superRefine((v, ctx) => {
    const daily = minutesBetween(v.workingHoursStart, v.workingHoursEnd);
    if (daily <= 0) {
      ctx.addIssue({ code: "custom", path: ["workingHoursEnd"], message: "End time must be after start time." });
      return;
    }
    const capacityHours = (daily * v.workingDays.length) / 60;
    if (v.weeklyAvailableHours > capacityHours) {
      ctx.addIssue({
        code: "custom",
        path: ["weeklyAvailableHours"],
        message: `Your working hours allow at most ${Math.floor(capacityHours)} hours a week.`,
      });
    }
  });

export type OnboardingInput = z.output<typeof onboardingSchema>;

/** Read the onboarding form (multi-value fields included) into a plain object. */
export function onboardingFormToObject(form: FormData) {
  return {
    displayName: form.get("displayName") ?? "",
    timezone: form.get("timezone") ?? "",
    workingHoursStart: form.get("workingHoursStart") ?? "",
    workingHoursEnd: form.get("workingHoursEnd") ?? "",
    workingDays: form.getAll("workingDays"),
    weeklyAvailableHours: form.get("weeklyAvailableHours") ?? "",
    communicationStyle: form.get("communicationStyle") ?? "",
    objectives: form.getAll("objectives").map(String),
  };
}

/** Which onboarding step owns a field (used to jump back to the first error). */
export const FIELD_STEP: Record<string, number> = {
  displayName: 0,
  timezone: 0,
  workingDays: 1,
  workingHoursStart: 1,
  workingHoursEnd: 1,
  weeklyAvailableHours: 1,
  communicationStyle: 2,
  objectives: 3,
};
