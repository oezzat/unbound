"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { dayKey } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runAction } from "@/server/action";
import { AppError, fromPostgresError, UnauthenticatedError, type ActionResult } from "@/server/errors";
import type { Json } from "@/lib/database.types";
import { parseInput } from "@/server/validate";
import { isPreviewMode } from "@/server/views/preview";
import { intakeAccount } from "./account";
import { buildApproval, reviewFormSchema } from "./approve";
import { answerIntake, getIntake, interpretIntake, readInterpretation } from "./service";

async function signedIn() {
  if (isPreviewMode()) {
    throw new AppError("forbidden", "This is preview data, so changes aren't saved. Sign in to a real account to try it.");
  }
  const db = await createSupabaseServerClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) throw UnauthenticatedError();
  return { db, user };
}

const answerFormSchema = z.object({ intakeId: z.uuid(), revision: z.coerce.number().int().min(0) });

/** Answer (or skip) the open clarifying questions; UNBOUND re-reads the goal with them. */
export async function answerQuestionsAction(_prev: unknown, form: FormData): Promise<ActionResult<{ status: string }>> {
  return runAction("intake.answer", async () => {
    const input = parseInput(answerFormSchema, { intakeId: form.get("intakeId"), revision: form.get("revision") });
    const skipAll = form.get("intent") === "skip";
    const { db, user } = await signedIn();
    const intake = await getIntake(db, input.intakeId);
    const responses: Record<string, string | null> = {};
    for (const [key, value] of form.entries()) {
      if (!key.startsWith("answer:") || typeof value !== "string") continue;
      const id = key.slice("answer:".length);
      // A chosen option and free text can both be sent; free text wins.
      const prev = responses[id];
      responses[id] = skipAll ? null : value.trim() || prev || null;
    }
    const updated = await answerIntake(db, intake, await intakeAccount(db, user.id), responses, input.revision);
    revalidatePath(`/capture/${input.intakeId}`);
    return { status: updated.status };
  });
}

/** Try the interpretation again after a failure, or re-read the goal from scratch. */
export async function retryInterpretationAction(_prev: unknown, form: FormData): Promise<ActionResult<{ status: string }>> {
  return runAction("intake.retry", async () => {
    const { intakeId } = parseInput(z.object({ intakeId: z.uuid() }), { intakeId: form.get("intakeId") });
    const { db, user } = await signedIn();
    const intake = await getIntake(db, intakeId);
    const updated = await interpretIntake(db, intake, await intakeAccount(db, user.id));
    revalidatePath(`/capture/${intakeId}`);
    return { status: updated.status };
  });
}

/** Approve the reviewed goal, with the user's edits. Nothing is committed before this. */
export async function approveIntakeAction(_prev: unknown, form: FormData): Promise<ActionResult<{ goalId: string }>> {
  const result = await runAction("intake.approve", async () => {
    const raw = Object.fromEntries(
      [
        "intakeId",
        "revision",
        "title",
        "desiredOutcome",
        "motivation",
        "targetDate",
        "budgetAmount",
        "budgetCurrency",
        "hoursPerWeek",
        "criteria",
        "resources",
        "constraints",
        "experience",
        "risks",
        "acknowledgeRisk",
      ].flatMap((k) => {
        const v = form.get(k);
        return typeof v === "string" ? [[k, v]] : [];
      }),
    );
    const parsed = parseInput(reviewFormSchema, raw);
    const { db, user } = await signedIn();
    const intake = await getIntake(db, parsed.intakeId);
    const interpretation = readInterpretation(intake);
    if (!interpretation) throw new AppError("validation", "UNBOUND hasn't read this goal yet. Try again first.");
    const account = await intakeAccount(db, user.id);
    const approval = buildApproval({
      form: parsed,
      interpretation,
      originalIntent: intake.original_intent,
      today: dayKey(new Date(), account.timezone),
    });
    const res = await db.rpc("approve_goal_intake", {
      p_intake_id: intake.id,
      p_expected_revision: parsed.revision,
      p_goal: approval.goal as unknown as Json,
      p_criteria: approval.criteria as unknown as Json,
      p_approved: approval.approved as unknown as Json,
    });
    if (res.error) throw fromPostgresError(res.error);
    return { goalId: intake.goal_id };
  });
  if (result.ok) {
    revalidatePath("/", "layout");
    redirect(`/goals/${result.data.goalId}?approved=1`);
  }
  return result;
}
