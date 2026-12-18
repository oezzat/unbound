import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function PageHeader({
  eyebrow,
  title,
  children,
  actions,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="grid min-w-0 gap-1">
        {eyebrow ? <div className="text-muted-foreground text-sm">{eyebrow}</div> : null}
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem]">{title}</h1>
        {children ? <div className="text-muted-foreground max-w-prose text-[0.9375rem] text-pretty">{children}</div> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Section({
  title,
  id,
  action,
  children,
  className,
  description,
}: {
  title: React.ReactNode;
  id?: string;
  action?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const headingId = id ? `${id}-heading` : undefined;
  return (
    <section aria-labelledby={headingId} className={cn("grid gap-3", className)} id={id}>
      <div className="flex items-baseline justify-between gap-4">
        <div className="grid gap-0.5">
          <h2 id={headingId} className="text-muted-foreground text-[0.8125rem] font-medium">
            {title}
          </h2>
          {description ? <p className="text-muted-foreground text-xs">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Hairline-divided list; the default container for rows of work. */
export function List({ children, className, label }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <ul aria-label={label} className={cn("bg-raised divide-y rounded-xl border", className)}>
      {children}
    </ul>
  );
}

/**
 * Progressive disclosure on native <details>: keyboard and screen-reader support for
 * free, works before JavaScript loads, and keeps complex plans folded until asked.
 */
export function Disclosure({
  summary,
  meta,
  children,
  open,
  id,
  className,
}: {
  summary: React.ReactNode;
  meta?: React.ReactNode;
  children: React.ReactNode;
  open?: boolean;
  id?: string;
  className?: string;
}) {
  return (
    <details open={open} id={id} className={cn("group/disclosure", className)}>
      <summary className="hover:bg-accent/50 focus-visible:ring-ring/50 -mx-2 flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 outline-none select-none focus-visible:ring-[3px]">
        <ChevronRight
          className="text-muted-foreground size-4 shrink-0 transition-transform group-open/disclosure:rotate-90"
          aria-hidden
        />
        <span className="min-w-0 flex-1">{summary}</span>
        {meta ? <span className="text-muted-foreground shrink-0 text-xs">{meta}</span> : null}
      </summary>
      <div className="pt-2 pb-1">{children}</div>
    </details>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid justify-items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center", className)}>
      {Icon ? <Icon className="text-muted-foreground/70 mb-1 size-6" aria-hidden /> : null}
      <p className="font-medium">{title}</p>
      {children ? <div className="text-muted-foreground max-w-sm text-sm text-pretty">{children}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("bg-muted animate-pulse rounded-md", className)} />;
}

/** Loading placeholder for a page: announced once, then silent shapes. */
export function PageSkeleton({ label, rows = 5 }: { label: string; rows?: number }) {
  return (
    <div className="grid gap-8" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="grid gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-72 max-w-full" />
      </div>
      <Skeleton className="h-14 w-full rounded-xl" />
      <div className="grid gap-2">
        <Skeleton className="h-4 w-24" />
        <div className="divide-y rounded-xl border">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3.5">
              <Skeleton className="size-4 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Meaningful progress: verified outcomes, never ticked tasks (PRD 1.3). */
export function OutcomeProgress({ verified, total, className }: { verified: number; total: number; className?: string }) {
  const pct = total ? Math.round((verified / total) * 100) : 0;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={verified}
        aria-label="Outcomes confirmed"
        aria-valuetext={`${verified} of ${total} outcomes confirmed`}
        className="bg-muted h-1 w-full overflow-hidden rounded-full"
      >
        <div className="bg-state-done h-full rounded-full transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-muted-foreground text-xs">
        {total ? (
          <>
            <span className="text-foreground font-medium tabular-nums">{verified}</span> of {total} outcomes confirmed
          </>
        ) : (
          "No outcomes defined yet"
        )}
      </p>
    </div>
  );
}

export function TextLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline",
        className,
      )}
    >
      {children}
    </Link>
  );
}
