import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { getAccount } from "@/server/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Set up UNBOUND" };

const hhmm = (t: string) => t.slice(0, 5);

export default async function OnboardingPage() {
  const { user, profile, preferences } = await getAccount();
  if (profile.onboarding_completed_at) redirect("/today");

  const supabase = await createSupabaseServerClient();
  const { data: windows } = await supabase.from("availability_windows").select("day_of_week").eq("user_id", user.id);
  const workingDays = windows?.length ? [...new Set(windows.map((w) => w.day_of_week))] : [1, 2, 3, 4, 5];

  return (
    <div className="flex justify-center">
      <OnboardingWizard
        timezones={Intl.supportedValuesOf("timeZone")}
        defaults={{
          displayName: profile.display_name ?? "",
          timezone: profile.timezone,
          workingHoursStart: hhmm(preferences.working_hours_start),
          workingHoursEnd: hhmm(preferences.working_hours_end),
          workingDays,
          weeklyAvailableHours: preferences.weekly_available_minutes ? String(preferences.weekly_available_minutes / 60) : "6",
          communicationStyle: preferences.communication_style,
          objectives: preferences.primary_objectives,
        }}
      />
    </div>
  );
}
