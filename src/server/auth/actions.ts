"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env.public";
import { safeNextPath, HOME_ROUTE } from "@/lib/routes";
import { runAction } from "@/server/action";
import { AppError, ValidationError, type ActionResult } from "@/server/errors";
import { parseInput } from "@/server/validate";
import { logger } from "@/server/logger";
import { forgotPasswordSchema, resetPasswordSchema, signInSchema, signUpSchema } from "./schemas";

type Msg = { message: string };

const appUrl = () => publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

export async function signUpAction(_prev: unknown, form: FormData): Promise<ActionResult<Msg>> {
  return runAction("auth.signUp", async () => {
    const input = parseInput(signUpSchema, Object.fromEntries(form));
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        emailRedirectTo: `${appUrl()}/auth/confirm?next=/onboarding`,
        data: { display_name: input.displayName },
      },
    });
    if (error) {
      logger.info({ code: error.code }, "sign up rejected");
      if (error.code === "weak_password") throw ValidationError(error.message, { password: [error.message] });
      if (error.code === "over_email_send_rate_limit") throw new AppError("rate_limited", "Too many attempts. Try again in a minute.");
      throw new AppError("validation", "We couldn't create that account. Check your details and try again.");
    }
    // Same response whether or not the email already exists, to avoid account enumeration.
    return { message: "Check your email for a confirmation link to finish creating your account." };
  });
}

export async function signInAction(_prev: unknown, form: FormData): Promise<ActionResult<Msg>> {
  const result = await runAction("auth.signIn", async () => {
    const input = parseInput(signInSchema, Object.fromEntries(form));
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithPassword({ email: input.email, password: input.password });
    if (error) {
      if (error.code === "email_not_confirmed") {
        throw new AppError("validation", "Confirm your email first. We sent you a link when you signed up.");
      }
      throw new AppError("validation", "That email and password don't match.");
    }
    return { message: "", next: safeNextPath(input.next, HOME_ROUTE) };
  });
  if (result.ok) redirect(result.data.next);
  return result;
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login?signed_out=1");
}

export async function requestPasswordResetAction(_prev: unknown, form: FormData): Promise<ActionResult<Msg>> {
  return runAction("auth.requestPasswordReset", async () => {
    const input = parseInput(forgotPasswordSchema, Object.fromEntries(form));
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.resetPasswordForEmail(input.email, {
      redirectTo: `${appUrl()}/auth/confirm?next=/auth/reset-password`,
    });
    if (error) logger.warn({ code: error.code }, "password reset request failed");
    // Always the same answer, so the form can't be used to discover accounts.
    return { message: "If an account exists for that email, a reset link is on its way." };
  });
}

export async function updatePasswordAction(_prev: unknown, form: FormData): Promise<ActionResult<Msg>> {
  const result = await runAction("auth.updatePassword", async () => {
    const input = parseInput(resetPasswordSchema, Object.fromEntries(form));
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new AppError("unauthenticated", "Your reset link expired. Request a new one.");
    const { error } = await supabase.auth.updateUser({ password: input.password });
    if (error) {
      if (error.code === "same_password") throw ValidationError(error.message, { password: ["Choose a new password."] });
      throw new AppError("validation", "We couldn't update your password. Request a new reset link.");
    }
    return { message: "Password updated." };
  });
  if (result.ok) redirect(`${HOME_ROUTE}?password_updated=1`);
  return result;
}
