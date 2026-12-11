"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck, Menu, Settings, X, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/server/auth/actions";

const NAV = [
  { href: "/today", label: "Today", icon: CalendarCheck },
  { href: "/settings", label: "Settings", icon: Settings },
];

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="grid gap-1" aria-label="Main">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function SignOut() {
  return (
    <form action={signOutAction}>
      <Button type="submit" variant="ghost" className="w-full justify-start gap-3 px-3 text-muted-foreground">
        <LogOut className="size-4" aria-hidden />
        Sign out
      </Button>
    </form>
  );
}

export function AppShell({ userLabel, children }: { userLabel: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[240px_1fr]">
      <aside className="bg-card hidden border-r md:flex md:flex-col md:gap-6 md:p-4">
        <Link href="/today" className="px-3 pt-2 text-lg font-semibold tracking-tight">
          UNBOUND
        </Link>
        <NavLinks />
        <div className="mt-auto grid gap-2">
          <p className="text-muted-foreground truncate px-3 text-xs" title={userLabel}>
            {userLabel}
          </p>
          <SignOut />
        </div>
      </aside>

      <header className="bg-card sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4 md:hidden">
        <Link href="/today" className="font-semibold tracking-tight">
          UNBOUND
        </Link>
        <Button
          variant="ghost"
          size="icon"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X /> : <Menu />}
        </Button>
      </header>
      {open ? (
        <div id="mobile-nav" className="bg-card fixed inset-x-0 top-14 z-20 grid gap-4 border-b p-4 shadow-sm md:hidden">
          <NavLinks onNavigate={() => setOpen(false)} />
          <SignOut />
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8 md:py-10">{children}</main>
    </div>
  );
}
