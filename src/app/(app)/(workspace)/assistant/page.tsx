import type { Metadata } from "next";
import Link from "next/link";
import { MessageSquare, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IntentComposer, MessageComposer } from "@/components/work/composer";
import { EmptyState, List, PageHeader, Section } from "@/components/work/primitives";
import { AiUpdateRow } from "@/components/work/run-row";
import { relativePast } from "@/lib/format";
import { cn } from "@/lib/utils";
import { loadAssistant, loadTimezone } from "@/server/views/load";

// Capturing a goal has Claude read it in the same request.
export const maxDuration = 300;
export const metadata: Metadata = { title: "Assistant" };

export default async function AssistantPage({ searchParams }: PageProps<"/assistant">) {
  const sp = await searchParams;
  const fresh = sp.new === "1";
  const [data, tz] = await Promise.all([loadAssistant(typeof sp.c === "string" ? sp.c : undefined), loadTimezone()]);
  const active = fresh ? null : data.active;
  const now = new Date();
  const working = data.runs.filter((r) => r.status === "running" || r.status === "queued");
  const attention = data.runs.filter((r) => r.status === "failed" || r.status === "partial");
  const finished = data.runs.filter((r) => r.status === "succeeded" || r.status === "cancelled").slice(0, 6);

  return (
    <div className="grid gap-10">
      <PageHeader
        title="Assistant"
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/assistant?new=1">
              <Plus aria-hidden /> New
            </Link>
          </Button>
        }
      >
        Talk through a goal, ask for help, or hand work over. UNBOUND asks before it changes anything.
      </PageHeader>

      {data.conversations.length ? (
        <nav aria-label="Conversations" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {data.conversations.map((c) => {
            const current = active?.id === c.id;
            return (
              <Link
                key={c.id}
                href={`/assistant?c=${c.id}`}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring/50 grid min-w-44 shrink-0 gap-0.5 rounded-xl border px-3.5 py-2.5 outline-none focus-visible:ring-[3px]",
                  current ? "bg-raised border-foreground/20 shadow-xs" : "text-muted-foreground hover:bg-accent/40",
                )}
              >
                <span className={cn("truncate text-sm font-medium", current && "text-foreground")}>{c.title}</span>
                <span className="text-xs">{relativePast(c.updatedAt, now, tz)}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      {active ? (
        <section aria-labelledby="thread-title" className="grid gap-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="thread-title" className="font-medium">
              {active.title}
            </h2>
            {active.goal ? (
              <Link href={`/goals/${active.goal.id}`} className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline">
                Open goal
              </Link>
            ) : null}
          </div>
          <ol role="log" aria-label="Messages" className="grid gap-5">
            {data.messages.map((m) =>
              m.role === "user" ? (
                <li key={m.id} className="flex justify-end">
                  <div className="bg-primary/10 max-w-[85%] rounded-2xl rounded-br-md px-4 py-2.5 text-[0.9375rem] whitespace-pre-wrap text-pretty">
                    <span className="sr-only">You: </span>
                    {m.content}
                  </div>
                </li>
              ) : (
                <li key={m.id} className="flex gap-3">
                  <span className="bg-state-ai/12 mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full">
                    <Sparkles className="text-state-ai size-3.5" aria-hidden />
                  </span>
                  <div className="max-w-[85%] pt-0.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-pretty">
                    <span className="sr-only">UNBOUND: </span>
                    {m.content}
                  </div>
                </li>
              ),
            )}
          </ol>
          {!data.connected ? (
            <p role="status" className="bg-sunken text-muted-foreground rounded-xl border px-4 py-3 text-sm">
              UNBOUND’s planning assistant isn’t switched on yet, so it can’t reply. Your messages are saved, and it will pick up
              this conversation when it is.
            </p>
          ) : null}
          <MessageComposer conversationId={active.id} />
        </section>
      ) : (
        <section aria-label="Start a conversation" className="grid gap-4">
          {!data.conversations.length ? (
            <EmptyState icon={MessageSquare} title="Nothing here yet">
              Start with what you want to accomplish. UNBOUND will ask a few questions and suggest a plan.
            </EmptyState>
          ) : null}
          <IntentComposer autoFocus={fresh} />
        </section>
      )}

      <Section title="Work you’ve handed to UNBOUND" id="delegated" description="Research, drafts and checks it’s doing for you.">
        {data.runs.length ? (
          <div className="grid gap-6">
            {working.length ? (
              <List label="Working now">
                {working.map((r) => (
                  <AiUpdateRow key={r.id} run={r} tz={tz} />
                ))}
              </List>
            ) : null}
            {attention.length ? (
              <div className="grid gap-2">
                <p className="text-muted-foreground text-xs font-medium">Needs attention</p>
                <List label="Needs attention">
                  {attention.map((r) => (
                    <AiUpdateRow key={r.id} run={r} tz={tz} />
                  ))}
                </List>
              </div>
            ) : null}
            {finished.length ? (
              <div className="grid gap-2">
                <p className="text-muted-foreground text-xs font-medium">Finished</p>
                <List label="Finished">
                  {finished.map((r) => (
                    <AiUpdateRow key={r.id} run={r} tz={tz} />
                  ))}
                </List>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            Nothing yet. When a step in your plan is something UNBOUND can do, like research or a first draft, it shows up here.
          </p>
        )}
      </Section>
    </div>
  );
}
