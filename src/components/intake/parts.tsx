import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { FIELD_LABELS, type Assumption, type Check, type Source } from "@/server/intake/schema";

const SOURCE_META: Record<Source, { label: string; className: string; title: string } | null> = {
  stated: null,
  inferred: {
    label: "Inferred",
    className: "text-state-ai bg-state-ai/10",
    title: "Read from what you wrote. Change it if it's wrong.",
  },
  assumed: {
    label: "Assumed",
    className: "text-state-approval bg-state-approval/12",
    title: "You didn't say, so UNBOUND picked a default. Change it if it's wrong.",
  },
  unknown: { label: "Not given", className: "text-muted-foreground bg-muted", title: "Nothing to go on yet." },
};

/** Where a value came from. Stated values carry no badge: they're the user's own words. */
export function SourceBadge({ source }: { source: Source }) {
  const meta = SOURCE_META[source];
  if (!meta) return null;
  return (
    <span title={meta.title} className={cn("inline-flex h-5 items-center rounded-full px-2 text-[0.6875rem] font-medium", meta.className)}>
      {meta.label}
    </span>
  );
}

const SEVERITY = {
  blocker: { icon: CircleAlert, className: "border-destructive/40 bg-destructive/5", iconClass: "text-destructive", label: "Needs a decision" },
  warning: { icon: AlertTriangle, className: "border-state-approval/40 bg-state-approval/8", iconClass: "text-state-approval", label: "Worth a look" },
  info: { icon: Info, className: "bg-sunken", iconClass: "text-muted-foreground", label: "Note" },
} as const;

export function CheckList({ checks }: { checks: Check[] }) {
  if (!checks.length) return null;
  const order = { blocker: 0, warning: 1, info: 2 };
  return (
    <ul className="grid gap-2" aria-label="Things to check">
      {[...checks]
        .sort((a, b) => order[a.severity] - order[b.severity])
        .map((c, i) => {
          const s = SEVERITY[c.severity];
          return (
            <li key={i} className={cn("flex gap-3 rounded-xl border px-4 py-3 text-sm", s.className)}>
              <s.icon className={cn("mt-0.5 size-4 shrink-0", s.iconClass)} aria-hidden />
              <div className="grid gap-0.5">
                <p>
                  <span className="sr-only">{s.label}: </span>
                  {c.message}
                </p>
                {c.suggestion ? <p className="text-muted-foreground">{c.suggestion}</p> : null}
              </div>
            </li>
          );
        })}
    </ul>
  );
}

export function AssumptionList({ assumptions }: { assumptions: Assumption[] }) {
  if (!assumptions.length) {
    return <p className="text-muted-foreground text-sm">None. Everything above comes from what you wrote.</p>;
  }
  return (
    <ul className="bg-raised divide-y rounded-xl border" aria-label="Assumptions">
      {assumptions.map((a, i) => (
        <li key={i} className="grid gap-0.5 px-4 py-3">
          <p className="text-muted-foreground text-xs font-medium">{FIELD_LABELS[a.field]}</p>
          <p className="text-[0.9375rem]">{a.statement}</p>
          {a.rationale ? <p className="text-muted-foreground text-xs">{a.rationale}</p> : null}
        </li>
      ))}
    </ul>
  );
}
