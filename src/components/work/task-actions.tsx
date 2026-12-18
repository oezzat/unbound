"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/server/errors";
import { moveTaskAction } from "@/server/workspace/actions";
import { movesFor, type Move } from "@/lib/task-moves";
import type { ExecutionOwner, TaskStatus, WorkState } from "@/lib/work-state";

type Result = ActionResult<{ status: string }> | null;

function MoveButton({ taskId, version, move, size }: { taskId: string; version: number; move: Move; size?: "sm" | "default" }) {
  const [state, run, pending] = useActionState<Result, FormData>(moveTaskAction, null);
  return (
    <form action={run} className="contents">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="to" value={move.to} />
      <Button type="submit" size={size} variant={move.variant ?? "default"} disabled={pending} aria-describedby={state && !state.ok ? `${taskId}-${move.to}-err` : undefined}>
        {pending ? move.pendingLabel : move.label}
      </Button>
      {state && !state.ok ? (
        <p id={`${taskId}-${move.to}-err`} role="alert" className="text-destructive basis-full text-sm">
          {state.error.message}
        </p>
      ) : null}
    </form>
  );
}

export function TaskActions({
  taskId,
  version,
  state,
  status,
  owner,
  size,
}: {
  taskId: string;
  version: number;
  state: WorkState;
  status: TaskStatus;
  owner: ExecutionOwner;
  size?: "sm" | "default";
}) {
  const moves = movesFor(state, status, owner);
  if (!moves.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {moves.map((m) => (
        <MoveButton key={m.to} taskId={taskId} version={version} move={m} size={size} />
      ))}
    </div>
  );
}
