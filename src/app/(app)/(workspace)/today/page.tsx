import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, CalendarCheck, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { IntentComposer, IntentSuggestion } from "@/components/work/composer";
import { EmptyState, List, PageHeader, Section, TextLink } from "@/components/work/primitives";
import { AiUpdateRow } from "@/components/work/run-row";
import { StateBadge, StateIcon } from "@/components/work/state";
import { TaskActions } from "@/components/work/task-actions";
import { DueText, TaskRow } from "@/components/work/task-row";
import { formatMinutes, greeting } from "@/lib/format";
import type { TaskItem } from "@/lib/view-models";
import { loadTimezone, loadToday } from "@/server/views/load";

// Capturing a goal has Claude read it in the same request.
export const maxDuration = 300;
export const metadata: Metadata = { title: "Today" };

function NextAction({ task, tz }: { task: TaskItem; tz: string }) {
  const est = formatMinutes(task.estimateMinutes);
  return (
    <article aria-labelledby="next-title" className="bg-raised grid gap-4 rounded-2xl border p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <StateBadge state={task.state} />
        {task.goal ? (
          <Link href={`/goals/${task.goal.id}`} className="text-muted-foreground hover:text-foreground text-xs underline-offset-4 hover:underline">
            {task.goal.title}
          </Link>
        ) : null}
      </div>
      <div className="grid gap-2">
        <h3 id="next-title" className="text-xl leading-snug font-semibold tracking-tight text-balance">
          <Link href={`/tasks/${task.id}`} className="hover:underline focus-visible:underline underline-offset-4 outline-none">
            {task.title}
          </Link>
        </h3>
        {task.definitionOfDone ? (
          <p className="text-muted-foreground text-sm text-pretty">
            <span className="text-foreground/80 font-medium">Done when: </span>
            {task.definitionOfDone}
          </p>
        ) : null}
        <p className="text-muted-foreground flex flex-wrap gap-x-2 text-xs">
          {task.dueAt ? <DueText dueAt={task.dueAt} tz={tz} /> : null}
          {est ? <span>· About {est}</span> : null}
          {task.unlocks.length ? <span>· Unlocks {task.unlocks.length} more</span> : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <TaskActions taskId={task.id} version={task.version} state={task.state} status={task.status} owner={task.owner} />
        <Button variant="ghost" asChild>
          <Link href={`/tasks/${task.id}`}>
            Details <ArrowUpRight aria-hidden />
          </Link>
        </Button>
      </div>
    </article>
  );
}

export default async function TodayPage({ searchParams }: PageProps<"/today">) {
  const [data, tz, sp] = await Promise.all([loadToday(), loadTimezone(), searchParams]);
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: tz }).format(now);
  const decisions = data.inbox.approvals.length + data.inbox.reviews.length;

  return (
    <div className="grid gap-10">
      <div className="grid gap-6">
        <PageHeader eyebrow={date} title={`${greeting(now, tz)}${data.displayName ? `, ${data.displayName}` : ""}`} />
        {sp.welcome ? <Alert variant="success">You&apos;re set up. Pick an objective below, or describe a new one.</Alert> : null}
        {sp.password_updated ? <Alert variant="success">Your password was updated.</Alert> : null}
        <IntentComposer autoFocus={!data.hasGoals} />
      </div>

      {data.suggestions.length && !data.hasGoals ? (
        <Section title="From your setup" id="suggestions" description="Pick one to start. UNBOUND will ask a few questions first.">
          <ul className="bg-raised divide-y rounded-xl border">
            {data.suggestions.map((o) => (
              <IntentSuggestion key={o} text={o} />
            ))}
          </ul>
        </Section>
      ) : !data.hasGoals ? (
        <EmptyState icon={Sparkles} title="Start with one thing that matters">
          A goal can be big or small: run a 10K, launch a side business, learn a language. UNBOUND asks a few questions,
          drafts a plan, and you approve it before anything happens.
        </EmptyState>
      ) : (
        <>
          <Section title="Next up" id="next">
            {data.next ? (
              <NextAction task={data.next} tz={tz} />
            ) : (
              <EmptyState icon={CalendarCheck} title="You’re clear for now">
                Nothing is waiting on you. {data.aiUpdates.some((r) => r.status === "running") ? "UNBOUND is still working on a few things." : ""}
              </EmptyState>
            )}
          </Section>

          {decisions ? (
            <Link
              href="/approvals"
              className="bg-state-approval/10 hover:bg-state-approval/15 focus-visible:ring-ring/50 flex items-center gap-3 rounded-xl px-4 py-3 text-sm outline-none focus-visible:ring-[3px]"
            >
              <StateIcon state="approval" />
              <span className="flex-1">
                <span className="font-medium">
                  {decisions} {decisions === 1 ? "thing needs" : "things need"} your decision
                </span>
                <span className="text-muted-foreground"> · nothing changes until you decide</span>
              </span>
              <ArrowUpRight className="text-muted-foreground size-4" aria-hidden />
            </Link>
          ) : null}

          {data.alsoToday.length ? (
            <Section title="Then" id="then">
              <List label="Then">
                {data.alsoToday.map((t) => (
                  <TaskRow key={t.id} task={t} tz={tz} />
                ))}
              </List>
            </Section>
          ) : null}

          {data.upcoming.length ? (
            <Section title="Coming up this week" id="upcoming" action={<TextLink href="/timeline">Timeline</TextLink>}>
              <List label="Coming up this week">
                {data.upcoming.map((t) => (
                  <TaskRow key={t.id} task={t} tz={tz} />
                ))}
              </List>
            </Section>
          ) : null}

          {data.aiUpdates.length ? (
            <Section title="From UNBOUND" id="ai" action={<TextLink href="/assistant">All activity</TextLink>}>
              <List label="From UNBOUND">
                {data.aiUpdates.map((r) => (
                  <AiUpdateRow key={r.id} run={r} tz={tz} />
                ))}
              </List>
            </Section>
          ) : null}
        </>
      )}
    </div>
  );
}
