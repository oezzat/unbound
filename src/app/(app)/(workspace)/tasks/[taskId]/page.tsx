import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ExternalLink, FileText, Link2, StickyNote } from "lucide-react";
import { ApprovalCard } from "@/components/approvals/inbox";
import { CriteriaList } from "@/components/work/criteria";
import { Disclosure, List, Section } from "@/components/work/primitives";
import { RunStatusIcon } from "@/components/work/run-row";
import { StateBadge, StateIcon } from "@/components/work/state";
import { TaskActions } from "@/components/work/task-actions";
import { DueText, TaskRow } from "@/components/work/task-row";
import { formatMinutes, formatTime, relativePast } from "@/lib/format";
import type { Artifact, TaskWorkspace } from "@/lib/view-models";
import { OWNER_LABEL } from "@/lib/work-state";
import { loadTaskWorkspace, loadTimezone } from "@/server/views/load";

export async function generateMetadata({ params }: PageProps<"/tasks/[taskId]">): Promise<Metadata> {
  const { taskId } = await params;
  try {
    return { title: (await loadTaskWorkspace(taskId)).task.title };
  } catch {
    return { title: "Task" };
  }
}

/** One sentence that tells the user where this task stands and what happens next. */
function statusSentence(ws: TaskWorkspace): string {
  const t = ws.task;
  switch (t.state) {
    case "done":
      return "Done. Nice work.";
    case "blocked":
      return `This starts once ${t.waitingOn.map((w) => `“${w.title}”`).join(" and ")} ${t.waitingOn.length > 1 ? "are" : "is"} done.`;
    case "approval":
      return t.status === "awaiting_review"
        ? "UNBOUND finished its part. Read it, then accept it or send it back with changes."
        : "A proposed change to this task is waiting for your decision.";
    case "ai":
      return ws.runs.some((r) => r.status === "running")
        ? "UNBOUND is working on this now. You’ll be asked to review the result."
        : "UNBOUND will do this and ask you to review the result.";
    case "you":
      return t.status === "in_progress" ? "You’ve started this. Mark it done when it meets the bar below." : "This one is yours.";
  }
}

const RESOURCE_ICON = { link: Link2, source: Link2, file: FileText, note: StickyNote, contact: StickyNote } as const;

function ArtifactView({ a, tz }: { a: Artifact; tz: string }) {
  return (
    <article className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">{a.title}</h3>
        <span className="text-muted-foreground text-xs">
          {a.status === "accepted" ? "Accepted" : a.status === "rejected" ? "Sent back" : "Draft for your review"} ·{" "}
          {relativePast(a.createdAt, new Date(), tz)}
        </span>
      </div>
      {a.summary ? <p className="text-sm text-pretty">{a.summary}</p> : null}
      {a.body ? (
        <Disclosure summary={<span className="text-sm">Read the full {a.type === "research_report" ? "report" : "draft"}</span>}>
          {/* Shown as plain text with preserved line breaks: model output is never rendered as HTML (SECURITY.md). */}
          <div className="bg-sunken text-foreground/90 max-h-[28rem] overflow-y-auto rounded-lg border p-4 text-sm leading-relaxed whitespace-pre-wrap">
            {a.body}
          </div>
        </Disclosure>
      ) : null}
    </article>
  );
}

export default async function TaskPage({ params }: PageProps<"/tasks/[taskId]">) {
  const { taskId } = await params;
  const [ws, tz] = await Promise.all([loadTaskWorkspace(taskId), loadTimezone()]);
  const t = ws.task;
  const est = formatMinutes(t.estimateMinutes);
  const research = t.researchQuestion || ws.artifacts.length || ws.resources.some((r) => r.type === "source");
  const otherResources = ws.resources.filter((r) => !(research && r.type === "source"));
  const sources = ws.resources.filter((r) => r.type === "source");

  const facts: [string, React.ReactNode][] = [
    ["Who", OWNER_LABEL[t.owner]],
    ["Due", t.dueAt ? <DueText dueAt={t.dueAt} tz={tz} /> : "No date"],
    ...(est ? ([["Time", `About ${est}`]] as [string, string][]) : []),
    ["Energy", t.energy[0].toUpperCase() + t.energy.slice(1)],
  ];

  return (
    <div className="grid gap-9">
      <div className="grid gap-4">
        <nav aria-label="Breadcrumb" className="text-muted-foreground flex flex-wrap items-center gap-1 text-sm">
          {t.goal ? (
            <Link href={`/goals/${t.goal.id}`} className="hover:text-foreground inline-flex items-center gap-1">
              <ChevronLeft className="size-4" aria-hidden /> {t.goal.title}
            </Link>
          ) : (
            <Link href="/today" className="hover:text-foreground inline-flex items-center gap-1">
              <ChevronLeft className="size-4" aria-hidden /> Today
            </Link>
          )}
          {t.milestone ? <span aria-hidden>/</span> : null}
          {t.milestone && t.goal ? (
            <Link href={`/goals/${t.goal.id}#m-${t.milestone.id}`} className="hover:text-foreground">
              {t.milestone.title}
            </Link>
          ) : null}
        </nav>
        <div className="grid gap-3">
          <StateBadge state={t.state} className="w-fit" />
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem]">{t.title}</h1>
          <p className="text-muted-foreground text-[0.9375rem] text-pretty">{statusSentence(ws)}</p>
        </div>
        <TaskActions taskId={t.id} version={t.version} state={t.state} status={t.status} owner={t.owner} />
        <dl className="text-sm grid grid-cols-2 gap-x-6 gap-y-3 border-y py-4 sm:grid-cols-4">
          {facts.map(([k, v]) => (
            <div key={k} className="grid gap-0.5">
              <dt className="text-muted-foreground text-xs">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {ws.approval ? (
        <Section title="Waiting on your decision" id="decide">
          <div className="bg-raised rounded-xl border">
            <ApprovalCard item={ws.approval} tz={tz} idPrefix="task-" />
          </div>
        </Section>
      ) : null}

      <Section title="Done when" id="done-when">
        <div className="bg-raised grid gap-4 rounded-xl border p-5">
          {t.definitionOfDone ? <p className="text-[0.9375rem] text-pretty">{t.definitionOfDone}</p> : <p className="text-muted-foreground text-sm">Not defined yet.</p>}
          {ws.criteria.length ? <CriteriaList criteria={ws.criteria} /> : null}
        </div>
      </Section>

      {t.waitingOn.length || t.unlocks.length ? (
        <Section title="Order" id="order">
          <div className="grid gap-3 text-sm">
            {t.waitingOn.length ? (
              <div className="grid gap-1.5">
                <p className="text-muted-foreground text-xs">Starts after</p>
                {t.waitingOn.map((w) => (
                  <Link key={w.id} href={`/tasks/${w.id}`} className="inline-flex items-center gap-2 hover:underline underline-offset-4">
                    <StateIcon state="blocked" className="size-3.5" /> {w.title}
                  </Link>
                ))}
              </div>
            ) : null}
            {t.unlocks.length ? (
              <div className="grid gap-1.5">
                <p className="text-muted-foreground text-xs">Finishing this unlocks</p>
                {t.unlocks.map((w) => (
                  <Link key={w.id} href={`/tasks/${w.id}`} className="w-fit hover:underline underline-offset-4">
                    {w.title}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        </Section>
      ) : null}

      {research ? (
        <Section title="Research" id="research">
          <div className="bg-raised grid gap-5 rounded-xl border p-5">
            {t.researchQuestion ? (
              <p className="text-sm">
                <span className="text-muted-foreground">Question: </span>
                {t.researchQuestion}
              </p>
            ) : null}
            {ws.artifacts.map((a) => (
              <ArtifactView key={a.id} a={a} tz={tz} />
            ))}
            {!ws.artifacts.length ? <p className="text-muted-foreground text-sm">No findings yet.</p> : null}
            {sources.length ? (
              <Disclosure summary={<span className="text-sm">Sources</span>} meta={`${sources.length}`}>
                <ul className="grid gap-2">
                  {sources.map((r) => (
                    <li key={r.id}>
                      <a href={r.url!} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-start gap-2 text-sm hover:underline underline-offset-4">
                        <ExternalLink className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-hidden />
                        {r.title}
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </Disclosure>
            ) : null}
          </div>
        </Section>
      ) : null}

      {otherResources.length ? (
        <Section title="Resources" id="resources">
          <ul className="bg-raised divide-y rounded-xl border">
            {otherResources.map((r) => {
              const Icon = RESOURCE_ICON[r.type];
              return (
                <li key={r.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                  <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="grid gap-0.5">
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline underline-offset-4">
                        {r.title}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      <span className="font-medium">{r.title}</span>
                    )}
                    {r.note ? <p className="text-muted-foreground whitespace-pre-wrap">{r.note}</p> : null}
                    {r.addedByAi ? <p className="text-muted-foreground text-xs">Found by UNBOUND</p> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      {ws.subtasks.length ? (
        <Section title="Steps" id="steps">
          <List label="Steps">
            {ws.subtasks.map((s) => (
              <TaskRow key={s.id} task={s} tz={tz} showGoal={false} />
            ))}
          </List>
        </Section>
      ) : null}

      {t.description || t.desiredOutcome ? (
        <Disclosure summary={<span className="text-muted-foreground text-[0.8125rem] font-medium">Context</span>}>
          <div className="grid gap-3 text-sm text-pretty">
            {t.desiredOutcome ? (
              <p>
                <span className="text-muted-foreground">Why: </span>
                {t.desiredOutcome}
              </p>
            ) : null}
            {t.description ? <p className="whitespace-pre-wrap">{t.description}</p> : null}
          </div>
        </Disclosure>
      ) : null}

      {ws.runs.length ? (
        <Section title="What UNBOUND did" id="activity">
          <ul className="grid gap-4">
            {ws.runs.map((r) => (
              <li key={r.id} className="bg-raised grid gap-3 rounded-xl border p-4">
                <div className="flex items-start gap-3">
                  <RunStatusIcon status={r.status} className="mt-0.5" />
                  <div className="grid gap-0.5">
                    <p className="text-sm font-medium">{r.headline}</p>
                    {r.detail ? <p className="text-muted-foreground text-sm">{r.detail}</p> : null}
                    <p className="text-muted-foreground text-xs">{relativePast(r.at, new Date(), tz)}</p>
                  </div>
                </div>
                {r.steps.length ? (
                  <Disclosure summary={<span className="text-sm">Steps taken</span>} meta={`${r.steps.length}`} open={r.status === "running"}>
                    <ol className="border-muted ml-2 grid gap-2.5 border-l pl-4">
                      {r.steps.map((s, i) => (
                        <li key={i} className="text-sm">
                          <span className={s.ok ? "" : "text-state-blocked"}>{s.label}</span>
                          <span className="text-muted-foreground"> · {formatTime(s.at, tz)}</span>
                        </li>
                      ))}
                    </ol>
                  </Disclosure>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
