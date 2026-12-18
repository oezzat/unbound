import { Circle, CircleCheck, Lock, Signature, Sparkles, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { WORK_STATE_META, WORK_STATES, type WorkState } from "@/lib/work-state";

const ICON: Record<WorkState, LucideIcon> = {
  you: Circle,
  ai: Sparkles,
  approval: Signature,
  blocked: Lock,
  done: CircleCheck,
};

const TEXT: Record<WorkState, string> = {
  you: "text-state-you",
  ai: "text-state-ai",
  approval: "text-state-approval",
  blocked: "text-state-blocked",
  done: "text-state-done",
};

const SOFT: Record<WorkState, string> = {
  you: "bg-state-you/10",
  ai: "bg-state-ai/10",
  approval: "bg-state-approval/12",
  blocked: "bg-state-blocked/10",
  done: "bg-state-done/10",
};

/** The state glyph. Decorative by default; pass `label` when it stands alone. */
export function StateIcon({
  state,
  className,
  label,
  working,
}: {
  state: WorkState;
  className?: string;
  label?: boolean;
  /** Animate the AI glyph while a run is in progress (respects reduced motion). */
  working?: boolean;
}) {
  const Icon = ICON[state];
  return (
    <Icon
      className={cn("size-4 shrink-0", TEXT[state], working && state === "ai" && "ub-working", className)}
      strokeWidth={state === "you" ? 2.25 : 2}
      aria-hidden={label ? undefined : true}
      aria-label={label ? WORK_STATE_META[state].label : undefined}
      role={label ? "img" : undefined}
    />
  );
}

export function StateBadge({ state, short, className }: { state: WorkState; short?: boolean; className?: string }) {
  const meta = WORK_STATE_META[state];
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap",
        SOFT[state],
        "text-foreground/85",
        className,
      )}
    >
      <StateIcon state={state} className="size-3.5" />
      {short ? meta.short : meta.label}
    </span>
  );
}

/** Compact counts, e.g. "● 2 for you  ✦ 1 UNBOUND  ✎ 1 to decide". Zero counts are omitted. */
export function StateCounts({ counts, className }: { counts: Record<WorkState, number>; className?: string }) {
  const order: WorkState[] = ["you", "ai", "approval", "blocked"];
  const words: Record<WorkState, string> = {
    you: "for you",
    ai: "UNBOUND",
    approval: "to decide",
    blocked: "blocked",
    done: "done",
  };
  const shown = order.filter((s) => counts[s] > 0);
  if (!shown.length) return null;
  return (
    <ul className={cn("text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs", className)}>
      {shown.map((s) => (
        <li key={s} className="inline-flex items-center gap-1">
          <StateIcon state={s} className="size-3.5" />
          <span>
            <span className="text-foreground font-medium tabular-nums">{counts[s]}</span> {words[s]}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function StateLegend({ className }: { className?: string }) {
  return (
    <ul className={cn("text-muted-foreground flex flex-wrap gap-x-4 gap-y-2 text-xs", className)} aria-label="What the symbols mean">
      {WORK_STATES.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <StateIcon state={s} className="size-3.5" />
          {WORK_STATE_META[s].description}
        </li>
      ))}
    </ul>
  );
}
