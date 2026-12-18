import type { ExecutionOwner, TaskStatus, WorkState } from "./work-state";

export interface Move {
  to: TaskStatus;
  label: string;
  pendingLabel: string;
  variant?: "default" | "outline" | "ghost";
}

/** The moves the interface offers for a task, by what the user sees. */
export function movesFor(state: WorkState, status: TaskStatus, owner: ExecutionOwner): Move[] {
  if (state === "approval" && status === "awaiting_review")
    return [
      { to: "done", label: "Accept", pendingLabel: "Accepting…" },
      { to: "in_progress", label: "Send back", pendingLabel: "Sending back…", variant: "outline" },
    ];
  if (state !== "you") return [];
  if (status === "ready" || status === "scheduled") return [{ to: "in_progress", label: "Start", pendingLabel: "Starting…" }];
  if (status === "in_progress")
    return owner === "human"
      ? [{ to: "done", label: "Mark done", pendingLabel: "Saving…" }]
      : [{ to: "awaiting_review", label: "Ready for review", pendingLabel: "Saving…" }];
  return [];
}

