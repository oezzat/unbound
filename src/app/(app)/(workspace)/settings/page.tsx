import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOnboardedAccount } from "@/server/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/work/primitives";
import { isPreviewMode } from "@/server/views/preview";

export const metadata: Metadata = { title: "Settings" };

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function SettingsPage() {
  if (isPreviewMode())
    return (
      <div className="grid gap-6">
        <PageHeader title="Settings">Settings show your real profile. Sign in to a real account to see them.</PageHeader>
      </div>
    );
  const { user, profile, preferences } = await requireOnboardedAccount();
  const supabase = await createSupabaseServerClient();
  const { data: windows } = await supabase
    .from("availability_windows")
    .select("day_of_week,start_time,end_time")
    .eq("user_id", user.id)
    .order("day_of_week");

  const rows: [string, string][] = [
    ["Email", user.email ?? ""],
    ["Name", profile.display_name ?? "Not set"],
    ["Time zone", profile.timezone],
    ["Working days", (windows ?? []).map((w) => DAY[w.day_of_week]).join(", ") || "None"],
    ["Working hours", `${preferences.working_hours_start.slice(0, 5)}–${preferences.working_hours_end.slice(0, 5)}`],
    ["Weekly time for goals", preferences.weekly_available_minutes ? `${preferences.weekly_available_minutes / 60} hours` : "Not set"],
    ["Communication style", preferences.communication_style],
  ];

  return (
    <div className="grid gap-6">
      <PageHeader title="Settings" />
      <Card>
        <CardHeader>
          <CardTitle>Profile and preferences</CardTitle>
          <CardDescription>Captured during onboarding. Editing arrives with the goals release.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-[200px_1fr]">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground text-sm">{k}</dt>
                <dd className="text-sm">{v}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
