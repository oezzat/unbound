import { parseInput } from "@/server/validate";
import { createMilestoneSchema, type CreateMilestoneInput } from "./schemas";
import type { Db, Milestone, MilestoneStatus } from "./types";
import { unwrap, updateVersioned } from "./util";

export async function createMilestone(db: Db, userId: string, input: CreateMilestoneInput): Promise<Milestone> {
  const m = parseInput(createMilestoneSchema, input);
  return unwrap(
    await db
      .from("milestones")
      .insert({
        user_id: userId,
        goal_id: m.goalId,
        title: m.title,
        description: m.description,
        target_date: m.targetDate,
        position: m.position ?? 0,
      })
      .select()
      .single(),
  );
}

export async function listMilestones(db: Db, goalId: string): Promise<Milestone[]> {
  return unwrap(await db.from("milestones").select().eq("goal_id", goalId).order("position").order("created_at"));
}

export async function updateMilestone(
  db: Db,
  id: string,
  expectedVersion: number,
  patch: { title?: string; description?: string | null; targetDate?: string | null; position?: number },
): Promise<Milestone> {
  const p: Record<string, unknown> = {};
  if (patch.title !== undefined) p.title = patch.title;
  if (patch.description !== undefined) p.description = patch.description;
  if (patch.targetDate !== undefined) p.target_date = patch.targetDate;
  if (patch.position !== undefined) p.position = patch.position;
  return updateVersioned(db, "milestones", id, expectedVersion, p, "Milestone");
}

export async function transitionMilestone(db: Db, id: string, to: MilestoneStatus, expectedVersion: number) {
  return unwrap(
    await db
      .rpc("transition_milestone", { p_milestone_id: id, p_to_status: to, p_expected_version: expectedVersion }),
    "Milestone",
  );
}
