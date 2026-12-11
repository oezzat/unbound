import { parseInput } from "@/server/validate";
import { createGoalSchema, updateGoalSchema, type CreateGoalInput, type UpdateGoalInput } from "./schemas";
import type { Db, Goal, GoalStatus } from "./types";
import { unwrap, updateVersioned } from "./util";

export async function createGoal(db: Db, userId: string, input: CreateGoalInput): Promise<Goal> {
  const g = parseInput(createGoalSchema, input);
  return unwrap(
    await db
      .from("goals")
      .insert({
        user_id: userId,
        title: g.title,
        description: g.description,
        desired_outcome: g.desiredOutcome,
        motivation: g.motivation,
        target_date: g.targetDate,
        priority: g.priority,
        source: g.source,
      })
      .select()
      .single(),
  );
}

export async function getGoal(db: Db, id: string): Promise<Goal> {
  return unwrap(await db.from("goals").select().eq("id", id).maybeSingle(), "Goal");
}

export async function listGoals(db: Db, opts: { statuses?: GoalStatus[] } = {}): Promise<Goal[]> {
  let q = db.from("goals").select().order("priority").order("created_at");
  if (opts.statuses?.length) q = q.in("status", opts.statuses);
  return unwrap(await q);
}

export async function updateGoal(db: Db, id: string, expectedVersion: number, input: UpdateGoalInput): Promise<Goal> {
  const g = parseInput(updateGoalSchema, input);
  const patch: Record<string, unknown> = {};
  if (g.title !== undefined) patch.title = g.title;
  if (g.description !== undefined) patch.description = g.description;
  if (g.desiredOutcome !== undefined) patch.desired_outcome = g.desiredOutcome;
  if (g.motivation !== undefined) patch.motivation = g.motivation;
  if (g.targetDate !== undefined) patch.target_date = g.targetDate;
  if (g.priority !== undefined) patch.priority = g.priority;
  return updateVersioned(db, "goals", id, expectedVersion, patch, "Goal");
}

export async function transitionGoal(db: Db, id: string, to: GoalStatus, expectedVersion: number): Promise<Goal> {
  return unwrap(
    await db.rpc("transition_goal", { p_goal_id: id, p_to_status: to, p_expected_version: expectedVersion }),
    "Goal",
  );
}

/** Progress = verified required outcome criteria / required (non-waived) outcome criteria. */
export async function getGoalProgress(db: Db, goalId: string) {
  const rows = unwrap(await db.from("criteria").select("status, required").eq("goal_id", goalId));
  const counted = rows.filter((c) => c.required && c.status !== "waived");
  const verified = counted.filter((c) => c.status === "verified").length;
  return { verified, total: counted.length, ratio: counted.length ? verified / counted.length : 0 };
}
