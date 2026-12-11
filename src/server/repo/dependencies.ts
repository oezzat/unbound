import { z } from "zod";
import { parseInput } from "@/server/validate";
import type { Db, Task, TaskDependency } from "./types";
import { unwrap } from "./util";

const edge = z.object({ predecessorId: z.uuid(), successorId: z.uuid() }).refine((e) => e.predecessorId !== e.successorId, {
  message: "A task can't depend on itself.",
  path: ["successorId"],
});

/** Add a finish-to-start dependency. The database rejects cycles (UB001 → ConflictError). */
export async function addDependency(
  db: Db,
  userId: string,
  input: { predecessorId: string; successorId: string },
): Promise<TaskDependency> {
  const e = parseInput(edge, input);
  return unwrap(
    await db
      .from("task_dependencies")
      .insert({ user_id: userId, predecessor_id: e.predecessorId, successor_id: e.successorId })
      .select()
      .single(),
  );
}

export async function removeDependency(db: Db, id: string): Promise<void> {
  const res = await db.from("task_dependencies").delete().eq("id", id);
  if (res.error) unwrap(res);
}

/** Predecessors of a task that are not yet done (what blocks it). */
export async function listBlockers(db: Db, taskId: string): Promise<Pick<Task, "id" | "title" | "status">[]> {
  const rows = unwrap(
    await db.from("task_dependencies").select("predecessor:tasks!task_dependencies_predecessor_id_user_id_fkey(id,title,status)").eq("successor_id", taskId),
  );
  return rows
    .map((r) => r.predecessor as Pick<Task, "id" | "title" | "status"> | null)
    .filter((t): t is Pick<Task, "id" | "title" | "status"> => !!t && t.status !== "done");
}
