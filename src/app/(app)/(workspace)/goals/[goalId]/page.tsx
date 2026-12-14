import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ListChecks, Sparkles } from "lucide-react";
import { ApprovalCard } from "@/components/approvals/inbox";
import { Alert } from "@/components/ui/alert";
import { CriteriaList } from "@/components/work/criteria";
import { Disclosure, EmptyState, List, OutcomeProgress, PageHeader, Section } from "@/components/work/primitives";
import { AiUpdateRow } from "@/components/work/run-row";
import { StateIcon } from "@/components/work/state";
import { TaskRow } from "@/components/work/task-row";
import { formatDayKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MilestoneView, TaskItem } from "@/lib/view-models";
import { WORK_STATE_META, WORK_STATES, type WorkState } from "@/lib/work-state";
import { findOpenIntake } from "@/server/views/capture";
import { loadGoalWorkspace, loadTimezone } from "@/server/views/load";

export async function generateMetadata({ params }: PageProps<"/goals/[goalId]">): Promise<Metadata> {
  const { goalId } = await params;
  try {
    return { title: (await loadGoalWorkspace(goalId)).goal.title };
  } catch {
    return { title: "Goal" };
  }
}

const STATUS_LABEL = {
  draft: "Needs a plan",
  planning: "Plan being shaped",
  active: "In progress",
  paused: "Paused",
  achieved: "Achieved",
  abandoned: "Stopped",
} as const;

const RISK = { on_track: null, at_risk: "At risk", late: "Behind" } as const;

function FilterBar({ goalId, show, counts }: { goalId: string; show: WorkState | null; counts: Record<WorkState, number> }) {
  const chip = (active: boolean) =>
    cn(
      "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
      active ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
    );
  return (
    <nav aria-label="Filter the plan" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      <Link href={`/goals/${goalId}#plan`} scroll={false} className={chip(!show)} aria-current={!show ? "true" : undefined}>
        Everything
      </Link>
      {WORK_STATES.filter((s) => counts[s] > 0).map((s) => (
        <Link
          key={s}
          href={`/goals/${goalId}?show=${s}#plan`}
          scroll={false}
          className={chip(show === s)}
          aria-current={show === s ? "true" : undefined}
        >
          <StateIcon state={s} className="size-3.5" />
          {WORK_STATE_META[s].short} <span className="tabular-nums opacity-70">{counts[s]}</span>
        </Link>
      ))}
    </nav>
  );
}

function MilestoneBlock({
  m,
  tasks,
  tz,
  current,
  filtered,
}: {
  m: MilestoneView;
  tasks: TaskItem[];
  tz: string;
  current: boolean;
  filtered: boolean;
}) {
  const done = m.tasks.filter((t) => t.state === "done").length;
  const isDone = m.status === "done";
  const risk = RISK[m.risk];
  return (
    <li id={`m-${m.id}`} className="relative scroll-mt-24 pl-8">
      <span
        aria-hidden
        className={cn(
          "bg-background absolute top-2.5 left-[5px] size-3 rounded-full border-2",
          isDone ? "border-state-done bg-state-done" : current ? "border-primary" : "border-muted-foreground/40",
        )}
      />
      <Disclosure
        open={current || filtered}
        summary={
          <span className="grid gap-0.5">
            <span className={cn("font-medium", isDone && "text-muted-foreground")}>{m.title}</span>
            <span className="text-muted-foreground text-xs">
              {m.targetDate ? formatDayKey(m.targetDate, { month: "short", day: "numeric" }) : "No date"}
              {isDone ? " · Reached" : current ? " · Current checkpoint" : ""}
              {risk && !isDone ? <span className="text-state-blocked font-medium"> · {risk}</span> : null}
            </span>
          </span>
        }
        meta={m.tasks.length ? `${done}/${m.tasks.length}` : undefined}
      >
        <div className="grid gap-3">
          {m.description ? <p className="text-muted-foreground text-sm">{m.description}</p> : null}
          {tasks.length ? (
            <List label={m.title}>
              {tasks.map((t) => (
                <TaskRow key={t.id} task={t} tz={tz} showGoal={false} />
              ))}
            </List>
          ) : (
            <p className="text-muted-foreground text-sm">{filtered ? "Nothing here matches this filter." : "No steps yet."}</p>
          )}
          {m.criteria.length ? (
            <div className="grid gap-2 pt-1">
              <p className="text-muted-foreground text-xs font-medium">Reached when</p>
              <CriteriaList criteria={m.criteria} />
            </div>
          ) : null}
        </div>
      </Disclosure>
    </li>
  );
}

export default async function GoalPage({ params, searchParams }: PageProps<"/goals/[goalId]">) {
  const [{ goalId }, sp] = await Promise.all([params, searchParams]);
  const [ws, tz] = await Promise.all([loadGoalWorkspace(goalId), loadTimezone()]);
  const { goal } = ws;
  const show = WORK_STATES.find((s) => s === sp.show) ?? null;
  const match = (t: TaskItem) => !show || t.state === show;
  const currentId = ws.milestones.find((m) => m.status === "in_progress" || m.status === "pending")?.id;
  const hasPlan = ws.milestones.length > 0 || ws.looseTasks.length > 0;
  const openIntake = goal.status === "draft" ? await findOpenIntake(goal.id) : null;

  return (
    <div className="grid gap-10">
      <div className="grid gap-4">
        <Link href="/goals" className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-sm">
          <ChevronLeft className="size-4" aria-hidden /> Goals
        </Link>
        <PageHeader
          eyebrow={
            <span>
              {STATUS_LABEL[goal.status]}
              {goal.targetDate ? ` · by ${formatDayKey(goal.targetDate, { month: "long", day: "numeric", year: "numeric" })}` : ""}
            </span>
          }
          title={goal.title}
        >
          {goal.outcome}
        </PageHeader>
        {openIntake ? (
          <Link
            href={`/capture/${openIntake}`}
            className="bg-state-approval/10 hover:bg-state-approval/15 focus-visible:ring-ring/50 rounded-xl px-4 py-3 text-sm font-medium outline-none focus-visible:ring-[3px]"
          >
            Finish reviewing this goal →
          </Link>
        ) : null}
        {sp.approved ? (
          <Alert variant="success">Goal approved. Next, UNBOUND drafts a plan for you to review.</Alert>
        ) : null}
        {goal.motivation ? (
          <Disclosure summary={<span className="text-muted-foreground text-sm">Why this matters to you</span>}>
            <p className="text-sm text-pretty">{goal.motivation}</p>
          </Disclosure>
        ) : null}
        {goal.originalIntent ? (
          <Disclosure summary={<span className="text-muted-foreground text-sm">In your words</span>}>
            <p className="text-sm text-pretty whitespace-pre-wrap">{goal.originalIntent}</p>
          </Disclosure>
        ) : null}
      </div>

      {ws.approvals.length ? (
        <Section title="Waiting on your decision" id="decide">
          <ul className="bg-raised divide-y rounded-xl border">
            {ws.approvals.map((a) => (
              <li key={a.id}>
                <ApprovalCard item={a} tz={tz} idPrefix="goal-" />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {ws.criteria.length ? (
        <Section title="You’ll know it’s done when" id="outcome">
          <div className="bg-raised grid gap-4 rounded-xl border p-5">
            <OutcomeProgress verified={goal.progress.verified} total={goal.progress.total} />
            <CriteriaList criteria={ws.criteria} />
          </div>
        </Section>
      ) : null}

      {ws.nextActions.length ? (
        <Section title="Next steps" id="next">
          <List label="Next steps">
            {ws.nextActions.map((t) => (
              <TaskRow key={t.id} task={t} tz={tz} showGoal={false} />
            ))}
          </List>
        </Section>
      ) : null}

      {hasPlan ? (
        <Section title="Plan" id="plan" description="Checkpoints in order. Open one to see its steps.">
          <FilterBar goalId={goal.id} show={show} counts={goal.counts} />
          <ol className="relative grid gap-2 before:absolute before:top-3 before:bottom-3 before:left-[10px] before:w-px before:bg-border">
            {ws.milestones.map((m) => (
              <MilestoneBlock key={m.id} m={m} tasks={m.tasks.filter(match)} tz={tz} current={m.id === currentId} filtered={!!show} />
            ))}
          </ol>
          {ws.looseTasks.filter(match).length ? (
            <Section title="Other steps" className="pt-2">
              <List label="Other steps">
                {ws.looseTasks.filter(match).map((t) => (
                  <TaskRow key={t.id} task={t} tz={tz} showGoal={false} />
                ))}
              </List>
            </Section>
          ) : null}
        </Section>
      ) : (
        <EmptyState icon={ListChecks} title={ws.approvals.length ? "A plan is ready for you" : "No plan yet"}>
          {ws.approvals.length
            ? "UNBOUND drafted a plan for this goal. Look it over above; nothing starts until you approve it."
            : "UNBOUND will ask a few questions about this goal and propose checkpoints and steps. You approve the plan before anything starts."}
        </EmptyState>
      )}

      {ws.runs.length ? (
        <Section title="What UNBOUND has done" id="activity">
          <List label="What UNBOUND has done">
            {ws.runs.map((r) => (
              <AiUpdateRow key={r.id} run={r} tz={tz} />
            ))}
          </List>
        </Section>
      ) : goal.status === "active" ? (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Sparkles className="text-state-ai size-4" aria-hidden /> UNBOUND hasn’t needed to do anything for this goal yet.
        </p>
      ) : null}
    </div>
  );
}
