"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runAction } from "@/server/action";
import { fromPostgresError, UnauthenticatedError, type ActionResult } from "@/server/errors";
import { sendEvent } from "@/server/jobs/client";
import { logger } from "@/server/logger";
import { parseInput } from "@/server/validate";
import { onboardingFormToObject, onboardingSchema } from "./schema";

export async function completeOnboardingAction(_prev: unknown, form: FormData): Promise<ActionResult<{ message: string }>> {
  const result = await runAction("onboarding.complete", async () => {
    const input = parseInput(onboardingSchema, onboardingFormToObject(form));
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw UnauthenticatedError();

    const { error } = await supabase.rpc("complete_onboarding", {
      p_timezone: input.timezone,
      p_working_hours_start: input.workingHoursStart,
      p_working_hours_end: input.workingHoursEnd,
      p_working_days: input.workingDays,
      p_weekly_available_minutes: Math.round(input.weeklyAvailableHours * 60),
      p_communication_style: input.communicationStyle,
      p_primary_objectives: input.objectives,
      p_display_name: input.displayName || undefined,
    });
    if (error) throw fromPostgresError(error);

    // Durable follow-up work runs in the background; onboarding never fails because of it.
    try {
      await sendEvent({ name: "user/onboarding.completed", data: { userId: user.id, objectiveCount: input.objectives.length } });
      await sendEvent({ name: "schedule/requested", data: { userId: user.id, reason: "availability_changed" } });
    } catch (err) {
      logger.warn({ err }, "could not enqueue onboarding event");
    }
    return { message: "Saved" };
  });
  if (result.ok) redirect("/today?welcome=1");
  return result;
}
