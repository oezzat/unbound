import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ONBOARDING_ROUTE } from "@/lib/routes";

/** The verified current user, or null. Cached per request. */
export const getCurrentUser = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Profile + preferences for the signed-in user (RLS-scoped). */
export const getAccount = cache(async () => {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const [{ data: profile, error: pErr }, { data: preferences, error: prefErr }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase.from("user_preferences").select("*").eq("user_id", user.id).single(),
  ]);
  if (pErr || prefErr || !profile || !preferences) throw new Error("Account data is unavailable.");
  return { user, profile, preferences };
});

/** For app pages: signed in AND onboarded, else redirect to the right place. */
export async function requireOnboardedAccount() {
  const account = await getAccount();
  if (!account.profile.onboarding_completed_at) redirect(ONBOARDING_ROUTE);
  return account;
}
