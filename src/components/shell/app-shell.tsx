"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { CalendarDays, Inbox, LogOut, MessageSquare, Settings, Sunrise, Target, X, type LucideIcon } from "lucide-react";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/server/auth/actions";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/today", label: "Today", icon: Sunrise },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/assistant", label: "Assistant", icon: MessageSquare },
  { href: "/timeline", label: "Timeline", icon: CalendarDays },
];

function isActive(pathname: string, href: string) {
  if (href === "/goals") return pathname.startsWith("/goals") || pathname.startsWith("/tasks");
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Count({ n, className }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span
      className={cn(
        "bg-state-approval text-background inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[0.6875rem] font-semibold tabular-nums",
        className,
      )}
    >
      {n}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

const itemClass = (active: boolean) =>
  cn(
    "flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
    active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
  );

function Wordmark() {
  return (
    <Link href="/today" className="focus-visible:ring-ring/50 rounded-md text-[0.9375rem] font-semibold tracking-[0.18em] outline-none focus-visible:ring-[3px]">
      UNBOUND
    </Link>
  );
}

function InboxSheet({
  open,
  onOpenChange,
  count,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="bg-background data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l shadow-xl outline-none sm:max-w-md">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <div>
              <Dialog.Title className="font-semibold">Needs your decision</Dialog.Title>
              <Dialog.Description className="text-muted-foreground text-xs">
                {count ? `${count} waiting. Nothing changes until you decide.` : "You're all caught up."}
              </Dialog.Description>
            </div>
            <Dialog.Close className="text-muted-foreground hover:bg-accent focus-visible:ring-ring/50 inline-flex size-9 items-center justify-center rounded-md outline-none focus-visible:ring-[3px]" aria-label="Close">
              <X className="size-4" aria-hidden />
            </Dialog.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4 pb-safe">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function AppShell({
  userLabel,
  inboxCount,
  inbox,
  inboxSheet,
  banner,
  children,
}: {
  userLabel: string;
  inboxCount: number;
  /** The inbox, rendered on the server: a permanent rail on wide screens, a sheet elsewhere. */
  inbox: React.ReactNode;
  /** The same inbox for the sheet, with its own element ids. */
  inboxSheet: React.ReactNode;
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // The sheet belongs to the page it was opened on, so navigating closes it.
  const [sheetPath, setSheetPath] = useState<string | null>(null);
  const sheet = sheetPath === pathname;
  const setSheet = (open: boolean) => setSheetPath(open ? pathname : null);

  const inboxButton = (className?: string) => (
    <button
      type="button"
      onClick={() => setSheet(true)}
      aria-haspopup="dialog"
      aria-label={`Decisions, ${inboxCount} waiting`}
      className={cn(
        "text-muted-foreground hover:text-foreground hover:bg-accent/60 focus-visible:ring-ring/50 relative inline-flex h-9 items-center gap-2 rounded-md px-2.5 text-sm font-medium outline-none focus-visible:ring-[3px]",
        className,
      )}
    >
      <Inbox className="size-4" aria-hidden />
      <Count n={inboxCount} />
    </button>
  );

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[232px_minmax(0,1fr)_380px]">
      <a
        href="#main"
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Sidebar (tablet and up) */}
      <aside className="bg-sunken/60 sticky top-0 hidden h-dvh flex-col gap-6 border-r px-3 py-5 md:flex">
        <div className="px-3">
          <Wordmark />
        </div>
        <nav aria-label="Main" className="grid gap-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined} className={itemClass(active)}>
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            );
          })}
          <button type="button" onClick={() => setSheet(true)} aria-haspopup="dialog" className={cn(itemClass(false), "xl:hidden")}>
            <Inbox className="size-4" aria-hidden />
            <span className="flex-1 text-left">Decisions</span>
            <Count n={inboxCount} />
          </button>
          <Link
            href="/approvals"
            aria-current={pathname === "/approvals" ? "page" : undefined}
            className={cn(itemClass(pathname === "/approvals"), "hidden xl:flex")}
          >
            <Inbox className="size-4" aria-hidden />
            <span className="flex-1">Decisions</span>
            <Count n={inboxCount} />
          </Link>
        </nav>
        <div className="mt-auto grid gap-0.5">
          <Link href="/settings" aria-current={pathname === "/settings" ? "page" : undefined} className={itemClass(pathname === "/settings")}>
            <Settings className="size-4" aria-hidden />
            Settings
          </Link>
          <form action={signOutAction}>
            <button type="submit" className={cn(itemClass(false), "w-full")}>
              <LogOut className="size-4" aria-hidden />
              Sign out
            </button>
          </form>
          <div className="flex items-center justify-between gap-2 px-3 pt-3">
            <p className="text-muted-foreground truncate text-xs" title={userLabel}>
              {userLabel}
            </p>
            <ThemeToggle className="-mr-2" />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Phone top bar */}
        <header className="bg-background/85 sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4 backdrop-blur md:hidden">
          <Wordmark />
          <div className="flex items-center gap-1">
            {inboxButton()}
            <ThemeToggle />
            <Link
              href="/settings"
              aria-label="Settings"
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex size-9 items-center justify-center rounded-md outline-none focus-visible:ring-[3px]"
            >
              <Settings className="size-4" aria-hidden />
            </Link>
          </div>
        </header>
        {banner}
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-28 outline-none sm:px-6 md:pt-10 md:pb-16 lg:px-10">
          {children}
        </main>
      </div>

      {/* Permanent decision rail on wide screens */}
      <aside aria-labelledby="rail-heading" className="bg-sunken/60 sticky top-0 hidden h-dvh flex-col border-l xl:flex">
        <div className="px-5 pt-6 pb-3">
          <h2 id="rail-heading" className="flex items-center gap-2 text-sm font-semibold">
            Needs your decision <Count n={inboxCount} />
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs">Nothing changes until you decide.</p>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-6">{inbox}</div>
      </aside>

      <InboxSheet open={sheet} onOpenChange={setSheet} count={inboxCount}>
        {inboxSheet}
      </InboxSheet>

      {/* Phone tab bar */}
      <nav aria-label="Main" className="bg-background/90 pb-safe fixed inset-x-0 bottom-0 z-30 border-t backdrop-blur md:hidden">
        <ul className="grid grid-cols-4">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "focus-visible:ring-ring/50 flex h-16 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-inset",
                    active ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  <Icon className={cn("size-5", active && "text-primary")} aria-hidden />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
