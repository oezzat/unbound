"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runAction } from "@/server/action";
import { AppError, ConflictError, fromPostgresError, UnauthenticatedError, type ActionResult } from "@/server/errors";
import { parseInput } from "@/server/validate";
import { isPreviewMode } from "@/server/views/preview";
import { requestReschedule } from "./request";
import { deferTaskSchema, milestoneDateSchema, pinBlockSchema, taskDeadlineSchema, unpinBlockSchema } from "./schemas";

/**
 * Manual overrides of the schedule. Each is the person's own decision, so it applies
 * directly (docs/ARCHITECTURE.md §6.3), then the remaining plan is recalculated
 * around it. Locked dates become hard constraints; pins become fixed blocks.
 */

async function signedIn() {
  if (isPreviewMode()) throw new AppError("forbidden", "This is preview data, so changes aren't saved.");
  const db = await createSupabaseServerClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) throw UnauthenticatedError();
  return { db, user };
}

function field(form: FormData, name: string): string | null {
  const v = form.get(name);
  return typeof v === "string" && v !== "" ? v : null;
}

export async function pinBlockAction(_prev: unknown, form: FormData): Promise<ActionResult<{ blockId: string }>> {
  return runAction("schedule.pin_block", async () => {
    const input = parseInput(pinBlockSchema, {
      taskId: field(form, "taskId"),
      startsAt: field(form, "startsAt"),
      endsAt: field(form, "endsAt"),
      blockType: field(form, "blockType") ?? undefined,
    });
    const { db, user } = await signedIn();
    const res = await db
      .from("task_schedules")
      .insert({ user_id: user.id, task_id: input.taskId, starts_at: input.startsAt, ends_at: input.endsAt, block_type: input.blockType, pinned: true })
      .select("id")
      .single();
    if (res.error) throw fromPostgresError(res.error);
    await requestReschedule(user.id, "pin_changed");
    revalidatePath("/", "layout");
    return { blockId: res.data.id };
  });
}

export async function unpinBlockAction(_prev: unknown, form: FormData): Promise<ActionResult<{ ok: true }>> {
  return runAction("schedule.unpin_block", async () => {
    const input = parseInput(unpinBlockSchema, { blockId: field(form, "blockId") });
    const { db, user } = await signedIn();
    const res = await db.from("task_schedules").update({ pinned: false }).eq("id", input.blockId).eq("user_id", user.id).select("id");
    if (res.error) throw fromPostgresError(res.error);
    await requestReschedule(user.id, "pin_changed");
    revalidatePath("/", "layout");
    return { ok: true as const };
  });
}

/** Lock a task's deadline (a hard constraint), or unlock it with null. */
export async function setTaskDeadlineAction(_prev: unknown, form: FormData): Promise<ActionResult<{ ok: true }>> {
  return runAction("schedule.set_task_deadline", async () => {
    const input = parseInput(taskDeadlineSchema, { taskId: field(form, "taskId"), version: field(form, "version"), dueAt: field(form, "dueAt") });
    const { db, user } = await signedIn();
    const patch = input.dueAt ? { due_at: input.dueAt, due_locked: true } : { due_locked: false };
    const res = await db.from("tasks").update(patch).eq("id", input.taskId).eq("version", input.version).select("id");
    if (res.error) throw fromPostgresError(res.error);
    if (!res.data.length) throw ConflictError();
    await requestReschedule(user.id, "task_changed");
    revalidatePath("/", "layout");
    return { ok: true as const };
  });
}

/** Lock a milestone's target date, or unlock it with null. */
export async function setMilestoneDateAction(_prev: unknown, form: FormData): Promise<ActionResult<{ ok: true }>> {
  return runAction("schedule.set_milestone_date", async () => {
    const input = parseInput(milestoneDateSchema, { milestoneId: field(form, "milestoneId"), version: field(form, "version"), targetDate: field(form, "targetDate") });
    const { db, user } = await signedIn();
    const patch = input.targetDate ? { target_date: input.targetDate, target_date_locked: true } : { target_date_locked: false };
    const res = await db.from("milestones").update(patch).eq("id", input.milestoneId).eq("version", input.version).select("id");
    if (res.error) throw fromPostgresError(res.error);
    if (!res.data.length) throw ConflictError();
    await requestReschedule(user.id, "task_changed");
    revalidatePath("/", "layout");
    return { ok: true as const };
  });
}

/** Don't start a task before a time (or clear that with null). */
export async function deferTaskAction(_prev: unknown, form: FormData): Promise<ActionResult<{ ok: true }>> {
  return runAction("schedule.defer_task", async () => {
    const input = parseInput(deferTaskSchema, { taskId: field(form, "taskId"), version: field(form, "version"), until: field(form, "until") });
    const { db, user } = await signedIn();
    const current = await db.from("tasks").select("deferral_count").eq("id", input.taskId).single();
    if (current.error) throw fromPostgresError(current.error);
    const res = await db
      .from("tasks")
      .update({ start_at: input.until, deferral_count: current.data.deferral_count + (input.until ? 1 : 0) })
      .eq("id", input.taskId)
      .eq("version", input.version)
      .select("id");
    if (res.error) throw fromPostgresError(res.error);
    if (!res.data.length) throw ConflictError();
    await requestReschedule(user.id, "task_changed");
    revalidatePath("/", "layout");
    return { ok: true as const };
  });
}

export async function rescheduleNowAction(): Promise<ActionResult<{ ok: true }>> {
  return runAction("schedule.reschedule_now", async () => {
    const { user } = await signedIn();
    await requestReschedule(user.id, "manual");
    return { ok: true as const };
  });
}
