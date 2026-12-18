"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runAction } from "@/server/action";
import { AppError, fromPostgresError, UnauthenticatedError, type ActionResult } from "@/server/errors";
import { transitionTask } from "@/server/repo";
import { createIntake, getIntake, interpretIntake } from "@/server/intake/service";
import { intakeAccount } from "@/server/intake/account";
import { parseInput } from "@/server/validate";
import { isPreviewMode } from "@/server/views/preview";
import { requestReschedule } from "@/server/scheduling/request";
import { intentSchema, messageSchema, moveTaskSchema, titleFromIntent } from "./schemas";

const PREVIEW_READ_ONLY = () =>
  new AppError("forbidden", "This is preview data, so changes aren't saved. Sign in to a real account to try it.");

async function signedIn() {
  if (isPreviewMode()) throw PREVIEW_READ_ONLY();
  const db = await createSupabaseServerClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) throw UnauthenticatedError();
  return { db, user };
}

/**
 * The primary input: "What do you want to accomplish?" Saves the user's words verbatim
 * as a draft goal with its intake record, has UNBOUND read them into a structured goal
 * (outcome, criteria, deadline, constraints, assumptions, questions), and opens the
 * review. If the AI is unavailable the words are still saved and the review offers a
 * retry or manual planning.
 */
export async function captureIntentAction(_prev: unknown, form: FormData): Promise<ActionResult<{ intakeId: string }>> {
  const result = await runAction("workspace.capture_intent", async () => {
    const { intent } = parseInput(intentSchema, { intent: form.get("intent") });
    const { db, user } = await signedIn();
    const { intakeId } = await createIntake(db, user.id, intent, titleFromIntent(intent));
    const intake = await getIntake(db, intakeId);
    await interpretIntake(db, intake, await intakeAccount(db, user.id));
    return { intakeId };
  });
  if (result.ok) {
    revalidatePath("/", "layout");
    redirect(`/capture/${result.data.intakeId}`);
  }
  return result;
}

export async function sendMessageAction(_prev: unknown, form: FormData): Promise<ActionResult<{ sent: true }>> {
  return runAction("workspace.send_message", async () => {
    const input = parseInput(messageSchema, { conversationId: form.get("conversationId"), content: form.get("content") });
    const { db, user } = await signedIn();
    const res = await db
      .from("messages")
      .insert({ user_id: user.id, conversation_id: input.conversationId, role: "user", content: input.content });
    if (res.error) throw fromPostgresError(res.error);
    await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", input.conversationId);
    revalidatePath("/assistant");
    return { sent: true as const };
  });
}

/** Start, finish, accept or send back a task. Guards and versions are enforced by transition_task(). */
export async function moveTaskAction(_prev: unknown, form: FormData): Promise<ActionResult<{ status: string }>> {
  return runAction("workspace.move_task", async () => {
    const input = parseInput(moveTaskSchema, {
      taskId: form.get("taskId"),
      to: form.get("to"),
      version: form.get("version"),
    });
    const { db, user } = await signedIn();
    const task = await transitionTask(db, input.taskId, input.to, input.version);
    await requestReschedule(user.id, task.status === "done" ? "task_completed" : "task_changed");
    revalidatePath("/", "layout");
    return { status: task.status };
  });
}
