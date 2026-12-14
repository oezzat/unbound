"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runAction } from "@/server/action";
import { AppError, fromPostgresError, UnauthenticatedError, type ActionResult } from "@/server/errors";
import { createGoal, transitionTask } from "@/server/repo";
import { parseInput } from "@/server/validate";
import { isPreviewMode } from "@/server/views/preview";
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
 * The primary input: "What do you want to accomplish?" Saves the intent as a draft
 * goal with an intake conversation holding the user's words, then opens that
 * conversation. Planning (clarifying questions, proposed plan) attaches here in M3.
 */
export async function captureIntentAction(_prev: unknown, form: FormData): Promise<ActionResult<{ conversationId: string }>> {
  const result = await runAction("workspace.capture_intent", async () => {
    const { intent } = parseInput(intentSchema, { intent: form.get("intent") });
    const { db, user } = await signedIn();
    const goal = await createGoal(db, user.id, { title: titleFromIntent(intent), description: intent, source: "manual" });
    const conv = await db
      .from("conversations")
      .insert({ user_id: user.id, goal_id: goal.id, kind: "goal_intake", title: goal.title })
      .select("id")
      .single();
    if (conv.error) throw fromPostgresError(conv.error);
    const msg = await db
      .from("messages")
      .insert({ user_id: user.id, conversation_id: conv.data.id, role: "user", content: intent });
    if (msg.error) throw fromPostgresError(msg.error);
    return { conversationId: conv.data.id };
  });
  if (result.ok) {
    revalidatePath("/", "layout");
    redirect(`/assistant?c=${result.data.conversationId}`);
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
    const { db } = await signedIn();
    const task = await transitionTask(db, input.taskId, input.to, input.version);
    revalidatePath("/", "layout");
    return { status: task.status };
  });
}
