import type { Metadata } from "next";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOnboardedAccount } from "@/server/auth/session";

export const metadata: Metadata = { title: "Today" };

function greeting(timezone: string) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: timezone }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export default async function TodayPage({ searchParams }: PageProps<"/today">) {
  const { profile, preferences } = await requireOnboardedAccount();
  const sp = await searchParams;
  const date = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: profile.timezone }).format(new Date());

  return (
    <div className="grid gap-6">
      <header className="grid gap-1">
        <p className="text-muted-foreground text-sm">{date}</p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {greeting(profile.timezone)}
          {profile.display_name ? `, ${profile.display_name}` : ""}
        </h1>
      </header>

      {sp.welcome ? <Alert variant="success">You&apos;re set up. Your objectives are saved below.</Alert> : null}
      {sp.password_updated ? <Alert variant="success">Your password was updated.</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Your primary objectives</CardTitle>
          <CardDescription>
            Goal planning arrives in the next release. These objectives will become your first goals.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2">
            {preferences.primary_objectives.map((o, i) => (
              <li key={i} className="rounded-md border px-3 py-2 text-sm">
                {o}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
