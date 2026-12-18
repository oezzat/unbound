import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { List, PageHeader, Section } from "@/components/work/primitives";
import { StateIcon } from "@/components/work/state";
import { TaskRow } from "@/components/work/task-row";
import { addDaysKey, dayKey, formatDayKey, formatTime, weekStartKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TimelineEntry } from "@/lib/view-models";
import { loadTimeline, loadTimezone } from "@/server/views/load";

export const metadata: Metadata = { title: "Timeline" };

const RISK = { on_track: null, at_risk: "At risk", late: "Behind" } as const;

function EntryRow({ e, tz }: { e: TimelineEntry; tz: string }) {
  const t = e.task;
  return (
    <li>
      <Link
        href={`/tasks/${t.id}`}
        className="hover:bg-accent/40 focus-visible:ring-ring/50 flex items-start gap-3 rounded-lg px-3 py-2.5 outline-none focus-visible:ring-[3px]"
      >
        <span className="text-muted-foreground w-16 shrink-0 pt-px text-xs tabular-nums">
          {e.kind === "block" ? formatTime(e.startsAt!, tz) : "Due"}
        </span>
        <StateIcon state={t.state} className="mt-0.5" working={t.state === "ai"} />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className={cn("text-sm leading-snug", t.state === "done" && "text-muted-foreground line-through")}>
            {e.kind === "block" && t.status === "awaiting_review" ? `Review: ${t.title}` : t.title}
          </span>
          <span className="text-muted-foreground text-xs">
            {e.kind === "block" && e.endsAt
              ? `${Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt!)) / 60_000)} min`
              : "Deadline"}
            {e.dueSameDay ? " · due today" : ""}
            {t.goal ? ` · ${t.goal.title}` : ""}
            {t.waitingOn.length ? ` · after “${t.waitingOn[0].title}”` : ""}
          </span>
        </span>
      </Link>
    </li>
  );
}

export default async function TimelinePage({ searchParams }: PageProps<"/timeline">) {
  const sp = await searchParams;
  const tz = await loadTimezone();
  const data = await loadTimeline(typeof sp.week === "string" ? sp.week : undefined);
  const today = dayKey(new Date(), tz);
  const thisWeek = weekStartKey(new Date(), tz);
  const end = addDaysKey(data.weekStart, 6);
  const empty = data.days.every((d) => !d.entries.length);

  return (
    <div className="grid gap-10">
      <PageHeader
        title="Timeline"
        actions={
          <nav aria-label="Week" className="flex items-center gap-1">
            <Button variant="ghost" size="icon" asChild>
              <Link href={`/timeline?week=${addDaysKey(data.weekStart, -7)}`} aria-label="Previous week">
                <ChevronLeft aria-hidden />
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild disabled={data.weekStart === thisWeek}>
              <Link href="/timeline" aria-current={data.weekStart === thisWeek ? "date" : undefined}>
                This week
              </Link>
            </Button>
            <Button variant="ghost" size="icon" asChild>
              <Link href={`/timeline?week=${addDaysKey(data.weekStart, 7)}`} aria-label="Next week">
                <ChevronRight aria-hidden />
              </Link>
            </Button>
          </nav>
        }
      >
        {formatDayKey(data.weekStart, { month: "long", day: "numeric" })} to {formatDayKey(end, { month: "long", day: "numeric" })}. Work is
        placed around your available time, and nothing is scheduled before the work it depends on.
      </PageHeader>

      <section aria-label="This week by day" className="grid gap-1">
        {data.days.map((d) => {
          const isToday = d.date === today;
          return (
            <div key={d.date} className={cn("grid gap-1 border-t py-3 sm:grid-cols-[7.5rem_1fr] sm:gap-4", isToday && "border-primary/50")}>
              <h2 className="pt-2 text-sm">
                <span className={cn("font-medium", isToday && "text-primary")}>{formatDayKey(d.date, { weekday: "long" })}</span>{" "}
                <span className="text-muted-foreground">{formatDayKey(d.date, { month: "short", day: "numeric" })}</span>
                {isToday ? <span className="sr-only"> (today)</span> : null}
              </h2>
              {d.entries.length ? (
                <ul className="-mx-3 grid sm:mx-0">
                  {d.entries.map((e) => (
                    <EntryRow key={e.key} e={e} tz={tz} />
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground/70 pt-2 text-sm">Nothing planned</p>
              )}
            </div>
          );
        })}
        {empty ? (
          <p className="text-muted-foreground border-t pt-4 text-sm">
            Nothing is scheduled this week. As your plans fill in, UNBOUND places work in your available hours.
          </p>
        ) : null}
      </section>

      {data.milestones.length ? (
        <Section title="Checkpoints ahead" id="checkpoints">
          <ol className="grid gap-2">
            {data.milestones.map((m) => (
              <li key={m.id} className="flex items-start gap-3 text-sm">
                <Flag className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="text-muted-foreground w-16 shrink-0 tabular-nums">{formatDayKey(m.date, { month: "short", day: "numeric" })}</span>
                <span className="grid gap-0.5">
                  <span>
                    {m.title}
                    {RISK[m.risk] ? <span className="text-state-blocked font-medium"> · {RISK[m.risk]}</span> : null}
                  </span>
                  <span className="text-muted-foreground text-xs">{m.goalTitle}</span>
                </span>
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      {data.blocked.length ? (
        <Section title="Waiting on earlier work" id="waiting" description="These start automatically once what they depend on is done.">
          <ul className="bg-raised divide-y rounded-xl border">
            {data.blocked.map((t) => (
              <li key={t.id} className="grid gap-1.5 px-4 py-3">
                <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                  {t.waitingOn.map((w, i) => (
                    <span key={w.id} className="inline-flex items-center gap-1.5">
                      {i > 0 ? <span>and</span> : null}
                      <Link href={`/tasks/${w.id}`} className="hover:text-foreground underline-offset-4 hover:underline">
                        {w.title}
                      </Link>
                    </span>
                  ))}
                  <ArrowRight className="size-3.5" aria-label="then" />
                </div>
                <Link href={`/tasks/${t.id}`} className="inline-flex items-center gap-2 text-sm hover:underline underline-offset-4">
                  <StateIcon state="blocked" className="size-3.5" /> {t.title}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {data.unscheduled.length ? (
        <Section title="Not on this week’s plan" id="later">
          <List label="Not on this week’s plan">
            {data.unscheduled.map((t) => (
              <TaskRow key={t.id} task={t} tz={tz} />
            ))}
          </List>
        </Section>
      ) : null}
    </div>
  );
}
