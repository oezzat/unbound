import { Circle, CircleCheck, CircleDashed, CircleMinus, CircleX } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Criterion } from "@/lib/view-models";

const META: Record<Criterion["status"], { icon: typeof Circle; label: string; tone: string }> = {
  unverified: { icon: Circle, label: "Not yet", tone: "text-muted-foreground" },
  pending_verification: { icon: CircleDashed, label: "Being checked", tone: "text-state-approval" },
  verified: { icon: CircleCheck, label: "Confirmed", tone: "text-state-done" },
  rejected: { icon: CircleX, label: "Not met yet", tone: "text-state-blocked" },
  waived: { icon: CircleMinus, label: "Waived", tone: "text-muted-foreground" },
};

const METHOD: Record<Criterion["method"], string> = {
  self_attest: "You confirm",
  evidence: "Needs evidence",
  metric: "Measured",
  ai_assisted: "UNBOUND checks, you confirm",
};

export function CriteriaList({ criteria, className }: { criteria: Criterion[]; className?: string }) {
  return (
    <ul className={cn("grid gap-2.5", className)}>
      {criteria.map((c) => {
        const m = META[c.status];
        return (
          <li key={c.id} className="flex items-start gap-2.5 text-sm">
            <m.icon className={cn("mt-0.5 size-4 shrink-0", m.tone)} aria-hidden />
            <span className="grid gap-0.5">
              <span className={cn(c.status === "verified" && "text-muted-foreground")}>{c.description}</span>
              <span className="text-muted-foreground text-xs">
                {m.label} · {METHOD[c.method]}
                {c.required ? "" : " · Optional"}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
