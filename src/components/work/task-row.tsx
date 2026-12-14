import Link from "next/link";
import { dueLabel, formatMinutes } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TaskItem } from "@/lib/view-models";
import { WORK_STATE_META } from "@/lib/work-state";
import { StateIcon } from "./state";

export function DueText({ dueAt, tz, now = new Date() }: { dueAt: string; tz: string; now?: Date }) {
  const d = dueLabel(dueAt, now, tz);
  return (
    <span className={cn(d.tone === "overdue" && "text-state-blocked font-medium", d.tone === "soon" && "text-foreground/80")}>
      {d.text}
    </span>
  );
}

/** Secondary line under a task: why it's in this state, then context. */
export function TaskMeta({ task, tz, showGoal = true }: { task: TaskItem; tz: string; showGoal?: boolean }) {
  const parts: React.ReactNode[] = [];
  if (task.state === "blocked" && task.waitingOn.length)
    parts.push(<span key="w">After “{task.waitingOn[0].title}”{task.waitingOn.length > 1 ? ` +${task.waitingOn.length - 1}` : ""}</span>);
  if (task.state === "approval")
    parts.push(<span key="a">{task.status === "awaiting_review" ? "Ready for your review" : "Waiting for your decision"}</span>);
  if (task.state === "ai" && task.owner !== "human") parts.push(<span key="ai">UNBOUND is working on this</span>);
  if (task.status === "in_progress" && task.state === "you") parts.push(<span key="ip">In progress</span>);
  if (showGoal && task.goal) parts.push(<span key="g">{task.goal.title}</span>);
  if (task.dueAt && task.state !== "done") parts.push(<DueText key="d" dueAt={task.dueAt} tz={tz} />);
  const est = task.state === "you" ? formatMinutes(task.estimateMinutes) : null;
  if (est) parts.push(<span key="e">{est}</span>);
  if (!parts.length) return null;
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-xs">
      {parts.map((p, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 ? <span aria-hidden>·</span> : null}
          {p}
        </span>
      ))}
    </p>
  );
}

export function TaskRow({ task, tz, showGoal = true }: { task: TaskItem; tz: string; showGoal?: boolean }) {
  const done = task.state === "done";
  return (
    <li>
      <Link
        href={`/tasks/${task.id}`}
        className="hover:bg-accent/40 focus-visible:ring-ring/50 group flex items-start gap-3 px-4 py-3 outline-none first:rounded-t-xl last:rounded-b-xl focus-visible:ring-[3px] focus-visible:ring-inset"
      >
        <StateIcon state={task.state} className="mt-0.5" working={task.state === "ai"} />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className={cn("text-[0.9375rem] leading-snug", done && "text-muted-foreground line-through decoration-1")}>
            {task.title}
          </span>
          <TaskMeta task={task} tz={tz} showGoal={showGoal} />
        </span>
        <span className="sr-only">, {WORK_STATE_META[task.state].label}</span>
      </Link>
    </li>
  );
}
