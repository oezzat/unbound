import Link from "next/link";
import { ArrowUpRight, Inbox as InboxIcon, TriangleAlert } from "lucide-react";
import { StateIcon } from "@/components/work/state";
import { TaskActions } from "@/components/work/task-actions";
import { Disclosure, EmptyState } from "@/components/work/primitives";
import { Button } from "@/components/ui/button";
import { relativePast } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ApprovalItem, InboxData, ReviewItem } from "@/lib/view-models";

function expiresIn(iso: string, now: Date) {
  const hours = (new Date(iso).getTime() - now.getTime()) / 3_600_000;
  if (hours < 24) return { text: "Expires today", urgent: true };
  const days = Math.round(hours / 24);
  return { text: `Expires in ${days} day${days === 1 ? "" : "s"}`, urgent: days <= 1 };
}

function UndecidableNote() {
  return (
    <p className="text-muted-foreground basis-full text-xs">
      Approving from here arrives with AI planning (roadmap M3). Until then nothing changes.
    </p>
  );
}

const RISK_LABEL = { low: "Low impact", medium: "Changes your plan", high: "Big change" } as const;

export function ApprovalCard({ item, tz, compact, idPrefix = "" }: { item: ApprovalItem; tz: string; compact?: boolean; idPrefix?: string }) {
  const now = new Date();
  const exp = expiresIn(item.expiresAt, now);
  const titleId = `${idPrefix}approval-${item.id}`;
  return (
    <article aria-labelledby={titleId} className="grid gap-3 px-4 py-4">
      <div className="flex items-start gap-3">
        <StateIcon state="approval" className="mt-0.5" />
        <div className="grid min-w-0 flex-1 gap-1">
          <h3 id={titleId} className="text-[0.9375rem] leading-snug font-medium text-pretty">
            {item.title}
          </h3>
          <p className="text-muted-foreground text-xs">
            {item.requestedBy} · {relativePast(item.createdAt, now, tz)} · {RISK_LABEL[item.risk]} ·{" "}
            <span className={cn(exp.urgent && "text-state-blocked font-medium")}>{exp.text}</span>
          </p>
        </div>
      </div>
      {item.rationale ? <p className="text-foreground/85 pl-7 text-sm text-pretty">{item.rationale}</p> : null}
      {item.changes.length ? (
        <div className="pl-7">
          <Disclosure
            open={!compact && item.changes.length <= 2}
            summary={<span className="text-sm">What changes</span>}
            meta={`${item.changes.length}`}
          >
            <ul className="text-muted-foreground grid list-disc gap-1 pl-5 text-sm">
              {item.changes.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </Disclosure>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pl-7">
        <Button size="sm" disabled={!item.canDecide}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={!item.canDecide}>
          Decline
        </Button>
        {item.href ? (
          <Button size="sm" variant="ghost" asChild>
            <Link href={item.href}>
              Open <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        ) : null}
        {!item.canDecide && !compact ? <UndecidableNote /> : null}
      </div>
    </article>
  );
}

export function ReviewCard({ item, tz, idPrefix = "" }: { item: ReviewItem; tz: string; idPrefix?: string }) {
  const titleId = `${idPrefix}review-${item.taskId}`;
  return (
    <article aria-labelledby={titleId} className="grid gap-3 px-4 py-4">
      <div className="flex items-start gap-3">
        <StateIcon state="approval" className="mt-0.5" />
        <div className="grid min-w-0 flex-1 gap-1">
          <h3 id={titleId} className="text-[0.9375rem] leading-snug font-medium text-pretty">
            Review: {item.title}
          </h3>
          <p className="text-muted-foreground text-xs">
            {item.goalTitle ? `${item.goalTitle} · ` : ""}Ready {relativePast(item.readyAt, new Date(), tz)}
          </p>
        </div>
      </div>
      {item.summary ? <p className="text-foreground/85 line-clamp-3 pl-7 text-sm text-pretty">{item.summary}</p> : null}
      <div className="flex flex-wrap items-center gap-2 pl-7">
        <TaskActions taskId={item.taskId} version={item.taskVersion} state="approval" status="awaiting_review" owner="ai" size="sm" />
        <Button size="sm" variant="ghost" asChild>
          <Link href={`/tasks/${item.taskId}`}>
            Read it <ArrowUpRight aria-hidden />
          </Link>
        </Button>
      </div>
    </article>
  );
}

export function inboxCount(inbox: InboxData) {
  return inbox.approvals.length + inbox.reviews.length;
}

/** Everything waiting on the user's decision, in one place (PRD US-APR-2). */
export function InboxList({
  inbox,
  tz,
  compact,
  idPrefix,
  failed,
}: {
  inbox: InboxData;
  tz: string;
  compact?: boolean;
  idPrefix?: string;
  failed?: boolean;
}) {
  if (failed)
    return (
      <EmptyState icon={TriangleAlert} title="Decisions didn’t load">
        Nothing was decided or changed. Reload the page to try again.
      </EmptyState>
    );
  if (!inboxCount(inbox))
    return (
      <EmptyState icon={InboxIcon} title="Nothing needs you right now">
        When UNBOUND wants to change your plan or has work for you to check, it waits here for your decision.
      </EmptyState>
    );
  return (
    <div className="grid gap-5">
      {inbox.approvals.length ? (
        <section aria-label="Approvals" className="grid gap-2">
          <h3 className="text-muted-foreground px-1 text-xs font-medium">Approve changes · {inbox.approvals.length}</h3>
          {compact && inbox.approvals.some((a) => !a.canDecide) ? (
            <div className="px-1">
              <UndecidableNote />
            </div>
          ) : null}
          <ul className="bg-raised divide-y rounded-xl border">
            {inbox.approvals.map((a) => (
              <li key={a.id}>
                <ApprovalCard item={a} tz={tz} compact={compact} idPrefix={idPrefix} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {inbox.reviews.length ? (
        <section aria-label="Reviews" className="grid gap-2">
          <h3 className="text-muted-foreground px-1 text-xs font-medium">Check UNBOUND’s work · {inbox.reviews.length}</h3>
          <ul className="bg-raised divide-y rounded-xl border">
            {inbox.reviews.map((r) => (
              <li key={r.taskId}>
                <ReviewCard item={r} tz={tz} idPrefix={idPrefix} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
