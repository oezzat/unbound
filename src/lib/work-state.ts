/**
 * The five kinds of work the interface distinguishes everywhere: one vocabulary,
 * one icon and one color per state, always shown with a text label.
 *
 * Pure and framework-free so it can be unit-tested and shared by server and client.
 */

export const WORK_STATES = ["you", "ai", "approval", "blocked", "done"] as const;
export type WorkState = (typeof WORK_STATES)[number];

export const WORK_STATE_META: Record<WorkState, { label: string; short: string; description: string }> = {
  you: { label: "Your move", short: "You", description: "Work for you to do" },
  ai: { label: "UNBOUND is on it", short: "AI", description: "Work UNBOUND is doing for you" },
  approval: { label: "Needs your decision", short: "Decide", description: "Waiting for your approval or review" },
  blocked: { label: "Blocked", short: "Blocked", description: "Waiting on earlier work" },
  done: { label: "Done", short: "Done", description: "Completed" },
};

export type TaskStatus = "draft" | "ready" | "scheduled" | "in_progress" | "awaiting_review" | "done" | "cancelled";
export type ExecutionOwner = "human" | "ai" | "collaborative";

export interface WorkStateInput {
  status: TaskStatus;
  executionOwner: ExecutionOwner;
  pendingApprovalId: string | null;
  /** From the task_readiness view: unmet predecessors and not finished. */
  isBlocked: boolean;
  /** An agent run for this task is queued or running. */
  agentActive: boolean;
}

/**
 * Map a task's stored status, owner and derived readiness to the state the user sees.
 * Precedence: finished > waiting on a decision > blocked > AI working > the user's move.
 */
export function deriveWorkState(t: WorkStateInput): WorkState {
  if (t.status === "done" || t.status === "cancelled") return "done";
  if (t.pendingApprovalId || t.status === "awaiting_review") return "approval";
  if (t.isBlocked) return "blocked";
  if (t.agentActive) return "ai";
  if (t.executionOwner === "ai" && t.status !== "draft") return "ai";
  return "you";
}

export const OWNER_LABEL: Record<ExecutionOwner, string> = {
  human: "You do this",
  ai: "UNBOUND does this, you review",
  collaborative: "UNBOUND prepares, you finish",
};

export function countByState<T extends { state: WorkState }>(items: T[]): Record<WorkState, number> {
  const counts: Record<WorkState, number> = { you: 0, ai: 0, approval: 0, blocked: 0, done: 0 };
  for (const i of items) counts[i.state] += 1;
  return counts;
}

export interface RankableTask {
  id: string;
  state: WorkState;
  status: TaskStatus;
  dueAt: string | null;
  priority: number; // 1 = highest
  goalPriority: number; // 1 = highest
  unlocks: number; // tasks waiting on this one
  deferrals: number;
  estimateMinutes: number | null;
}

/**
 * Interim deterministic Next Best Action ranking (PRD FR-SCH-5, simplified until the
 * M4 scheduler supplies slack and critical-path data). Only the user's own actionable
 * work is eligible. Higher score first; ties break on due date, then id for stability.
 */
export function rankNextActions<T extends RankableTask>(tasks: T[], now: Date, minutesLeftToday?: number): T[] {
  const eligible = tasks.filter((t) => t.state === "you" && ["ready", "scheduled", "in_progress"].includes(t.status));
  const score = (t: T) => {
    let s = 0;
    if (t.dueAt) {
      const hours = (new Date(t.dueAt).getTime() - now.getTime()) / 3_600_000;
      s += hours <= 0 ? 50 : hours <= 24 ? 40 : hours <= 72 ? 25 : hours <= 168 ? 10 : 0;
    }
    if (t.status === "in_progress") s += 15;
    s += (6 - t.priority) * 4;
    s += (6 - t.goalPriority) * 2;
    s += Math.min(t.unlocks, 5) * 5;
    s -= Math.min(t.deferrals, 5) * 3;
    if (minutesLeftToday !== undefined && t.estimateMinutes !== null && t.estimateMinutes > minutesLeftToday) s -= 10;
    return s;
  };
  return eligible
    .map((t) => ({ t, s: score(t) }))
    .sort(
      (a, b) =>
        b.s - a.s ||
        (a.t.dueAt ?? "9999").localeCompare(b.t.dueAt ?? "9999") ||
        a.t.id.localeCompare(b.t.id),
    )
    .map((x) => x.t);
}
