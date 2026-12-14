import "server-only";
import { fromPostgresError } from "@/server/errors";
import type { Db } from "@/server/repo/types";
import type { IntakeAccount } from "./service";

/** What goal capture needs to know about the user: time zone and weekly time from setup. */
export async function intakeAccount(db: Db, userId: string): Promise<IntakeAccount> {
  const [profile, prefs] = await Promise.all([
    db.from("profiles").select("timezone").eq("id", userId).single(),
    db.from("user_preferences").select("weekly_available_minutes").eq("user_id", userId).single(),
  ]);
  if (profile.error) throw fromPostgresError(profile.error);
  if (prefs.error) throw fromPostgresError(prefs.error);
  return {
    userId,
    timezone: profile.data.timezone,
    weeklyAvailableMinutes: prefs.data.weekly_available_minutes,
  };
}
