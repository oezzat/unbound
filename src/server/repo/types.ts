import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export type Db = SupabaseClient<Database>;
type Tables = Database["public"]["Tables"];
export type Row<T extends keyof Tables> = Tables[T]["Row"];
export type Insert<T extends keyof Tables> = Tables[T]["Insert"];
export type Update<T extends keyof Tables> = Tables[T]["Update"];

export type ViewRow<T extends keyof Database["public"]["Views"]> = Database["public"]["Views"][T]["Row"];

export type Goal = Row<"goals">;
export type Milestone = Row<"milestones">;
export type Task = Row<"tasks">;
export type TaskDependency = Row<"task_dependencies">;
export type Criterion = Row<"criteria">;
export type Evidence = Row<"completion_evidence">;
export type Verification = Row<"verifications">;

export const GOAL_STATUSES = ["draft", "planning", "active", "paused", "achieved", "abandoned"] as const;
export const MILESTONE_STATUSES = ["pending", "in_progress", "done", "cancelled"] as const;
export const TASK_STATUSES = ["draft", "ready", "scheduled", "in_progress", "awaiting_review", "done", "cancelled"] as const;
export const EXECUTION_OWNERS = ["human", "ai", "collaborative"] as const;
export const TASK_KINDS = ["action", "research", "draft", "review"] as const;

export type GoalStatus = (typeof GOAL_STATUSES)[number];
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
