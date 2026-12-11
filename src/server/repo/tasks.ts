import { parseInput } from "@/server/validate";
import { createTaskSchema, updateTaskSchema, type CreateTaskInput, type UpdateTaskInput } from "./schemas";
import type { Db, Task, TaskStatus } from "./types";
import { unwrap, updateVersioned } from "./util";

export async function createTask(db: Db, userId: string, input: CreateTaskInput): Promise<Task> {
  const t = parseInput(createTaskSchema, input);
  return unwrap(
    await db
      .from("tasks")
      .insert({
        user_id: userId,
        goal_id: t.goalId,
        milestone_id: t.milestoneId,
        parent_task_id: t.parentTaskId,
        title: t.title,
        description: t.description,
        desired_outcome: t.desiredOutcome,
        definition_of_done: t.definitionOfDone,
        kind: t.kind,
        execution_owner: t.executionOwner,
        priority: t.priority,
        estimated_human_minutes: t.estimatedHumanMinutes,
        estimated_ai_minutes: t.estimatedAiMinutes,
        start_at: t.startAt,
        due_at: t.dueAt,
        research_required: t.researchRequired,
        research_requirements: t.researchRequirements,
        energy: t.energy,
      })
      .select()
      .single(),
  );
}

export async function getTask(db: Db, id: string): Promise<Task> {
  return unwrap(await db.from("tasks").select().eq("id", id).maybeSingle(), "Task");
}

export async function listTasks(
  db: Db,
  filter: { goalId?: string; milestoneId?: string; parentTaskId?: string | null; statuses?: TaskStatus[] } = {},
): Promise<Task[]> {
  let q = db.from("tasks").select().order("due_at", { nullsFirst: false }).order("priority").order("created_at");
  if (filter.goalId) q = q.eq("goal_id", filter.goalId);
  if (filter.milestoneId) q = q.eq("milestone_id", filter.milestoneId);
  if (filter.parentTaskId === null) q = q.is("parent_task_id", null);
  else if (filter.parentTaskId) q = q.eq("parent_task_id", filter.parentTaskId);
  if (filter.statuses?.length) q = q.in("status", filter.statuses);
  return unwrap(await q);
}

const FIELD_MAP: Record<keyof UpdateTaskInput, string> = {
  title: "title",
  description: "description",
  desiredOutcome: "desired_outcome",
  definitionOfDone: "definition_of_done",
  kind: "kind",
  executionOwner: "execution_owner",
  priority: "priority",
  estimatedHumanMinutes: "estimated_human_minutes",
  estimatedAiMinutes: "estimated_ai_minutes",
  startAt: "start_at",
  dueAt: "due_at",
  researchRequired: "research_required",
  researchRequirements: "research_requirements",
  energy: "energy",
  milestoneId: "milestone_id",
};

export async function updateTask(db: Db, id: string, expectedVersion: number, input: UpdateTaskInput): Promise<Task> {
  const t = parseInput(updateTaskSchema, input);
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) if (v !== undefined) patch[FIELD_MAP[k as keyof UpdateTaskInput]] = v;
  return updateVersioned(db, "tasks", id, expectedVersion, patch, "Task");
}

export async function transitionTask(db: Db, id: string, to: TaskStatus, expectedVersion: number): Promise<Task> {
  return unwrap(
    await db.rpc("transition_task", { p_task_id: id, p_to_status: to, p_expected_version: expectedVersion }),
    "Task",
  );
}

export async function getTaskReadiness(db: Db, taskIds: string[]) {
  if (!taskIds.length) return [];
  return unwrap(await db.from("task_readiness").select().in("task_id", taskIds));
}
