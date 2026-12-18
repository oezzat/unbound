import Link from "next/link";
import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import { relativePast } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AgentRunItem } from "@/lib/view-models";
import { StateIcon } from "./state";

const STATUS_TEXT: Record<AgentRunItem["status"], string> = {
  queued: "Queued",
  running: "Working now",
  succeeded: "Finished",
  partial: "Partly finished",
  failed: "Needs attention",
  cancelled: "Stopped",
};

export function RunStatusIcon({ status, className }: { status: AgentRunItem["status"]; className?: string }) {
  if (status === "running") return <StateIcon state="ai" working className={className} />;
  if (status === "queued") return <Clock className={cn("text-state-ai size-4 shrink-0", className)} aria-hidden />;
  if (status === "failed" || status === "partial")
    return <CircleAlert className={cn("text-state-blocked size-4 shrink-0", className)} aria-hidden />;
  return <CircleCheck className={cn("text-state-done size-4 shrink-0", className)} aria-hidden />;
}

/** One line of AI activity: what UNBOUND did or is doing, and where. */
export function AiUpdateRow({ run, tz }: { run: AgentRunItem; tz: string }) {
  const href = run.task ? `/tasks/${run.task.id}` : run.goal ? `/goals/${run.goal.id}` : "/assistant";
  return (
    <li>
      <Link
        href={href}
        className="hover:bg-accent/40 focus-visible:ring-ring/50 flex items-start gap-3 px-4 py-3 outline-none first:rounded-t-xl last:rounded-b-xl focus-visible:ring-[3px] focus-visible:ring-inset"
      >
        <RunStatusIcon status={run.status} className="mt-0.5" />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-[0.9375rem] leading-snug">{run.headline}</span>
          {run.detail ? <span className="text-muted-foreground line-clamp-2 text-xs text-pretty">{run.detail}</span> : null}
          <span className="text-muted-foreground text-xs">
            {STATUS_TEXT[run.status]} · {relativePast(run.at, new Date(), tz)}
          </span>
        </span>
      </Link>
    </li>
  );
}
