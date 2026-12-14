import type { Metadata } from "next";
import Link from "next/link";
import { Target } from "lucide-react";
import { IntentComposer } from "@/components/work/composer";
import { Disclosure, EmptyState, OutcomeProgress, PageHeader, Section } from "@/components/work/primitives";
import { StateCounts } from "@/components/work/state";
import { formatDayKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { GoalSummary } from "@/lib/view-models";
import { loadGoals } from "@/server/views/load";

// Capturing a goal has Claude read it in the same request.
export const maxDuration = 300;
export const metadata: Metadata = { title: "Goals" };

const RISK = { on_track: null, at_risk: "At risk", late: "Behind" } as const;

function GoalRow({ goal }: { goal: GoalSummary }) {
  const risk = goal.nextMilestone ? RISK[goal.nextMilestone.risk] : null;
  return (
    <li>
      <Link
        href={`/goals/${goal.id}`}
        className="hover:bg-accent/40 focus-visible:ring-ring/50 grid gap-3 px-5 py-4 outline-none first:rounded-t-xl last:rounded-b-xl focus-visible:ring-[3px] focus-visible:ring-inset"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-base font-medium text-balance">{goal.title}</h3>
          {goal.targetDate ? (
            <span className="text-muted-foreground text-xs">By {formatDayKey(goal.targetDate, { month: "short", day: "numeric", year: "numeric" })}</span>
          ) : null}
        </div>
        {goal.outcome ? <p className="text-muted-foreground -mt-1.5 text-sm text-pretty">{goal.outcome}</p> : null}
        {goal.status === "active" || goal.status === "paused" ? (
          <>
            <OutcomeProgress verified={goal.progress.verified} total={goal.progress.total} className="max-w-sm" />
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              {goal.nextMilestone ? (
                <p className="text-xs">
                  <span className="text-muted-foreground">Next checkpoint: </span>
                  {goal.nextMilestone.title}
                  {risk ? <span className={cn("text-state-blocked ml-1.5 font-medium")}>· {risk}</span> : null}
                </p>
              ) : (
                <span />
              )}
              <StateCounts counts={goal.counts} />
            </div>
          </>
        ) : null}
      </Link>
    </li>
  );
}

export default async function GoalsPage() {
  const goals = await loadGoals();
  const active = goals.filter((g) => g.status === "active");
  const shaping = goals.filter((g) => g.status === "draft" || g.status === "planning");
  const paused = goals.filter((g) => g.status === "paused");
  const achieved = goals.filter((g) => g.status === "achieved");

  return (
    <div className="grid gap-10">
      <PageHeader title="Goals">What you’re working toward, and how close you are. Progress counts confirmed outcomes, not ticked boxes.</PageHeader>

      {!goals.length ? (
        <div className="grid gap-6">
          <EmptyState icon={Target} title="No goals yet">
            Say what you want to accomplish. UNBOUND shapes it into outcomes, checkpoints and next steps for you to approve.
          </EmptyState>
          <IntentComposer autoFocus />
        </div>
      ) : (
        <>
          {active.length ? (
            <Section title={`In progress · ${active.length}`} id="active">
              <ul className="bg-raised divide-y rounded-xl border">
                {active.map((g) => (
                  <GoalRow key={g.id} goal={g} />
                ))}
              </ul>
            </Section>
          ) : null}
          {shaping.length ? (
            <Section title="Being shaped" id="shaping" description="Waiting on a plan or on your approval of one.">
              <ul className="bg-raised divide-y rounded-xl border">
                {shaping.map((g) => (
                  <GoalRow key={g.id} goal={g} />
                ))}
              </ul>
            </Section>
          ) : null}
          {paused.length ? (
            <Section title="Paused" id="paused">
              <ul className="bg-raised divide-y rounded-xl border">
                {paused.map((g) => (
                  <GoalRow key={g.id} goal={g} />
                ))}
              </ul>
            </Section>
          ) : null}
          {achieved.length ? (
            <Disclosure summary={<span className="text-muted-foreground text-[0.8125rem] font-medium">Achieved · {achieved.length}</span>}>
              <ul className="bg-raised divide-y rounded-xl border">
                {achieved.map((g) => (
                  <GoalRow key={g.id} goal={g} />
                ))}
              </ul>
            </Disclosure>
          ) : null}
          <Section title="Add a goal" id="new">
            <IntentComposer size="md" />
          </Section>
        </>
      )}
    </div>
  );
}
