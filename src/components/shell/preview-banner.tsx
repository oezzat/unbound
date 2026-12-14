"use client";

import { usePathname } from "next/navigation";

const SCENARIOS = [
  ["sample", "Sample data"],
  ["empty", "New account"],
  ["error", "Failing"],
] as const;

/** Shown only in local preview mode, so sample data is never mistaken for real data. */
export function PreviewBanner() {
  const pathname = usePathname();
  return (
    <div className="bg-state-approval/12 flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-xs sm:px-6">
      <span className="font-medium">Preview with sample data. Changes aren’t saved.</span>
      <span className="text-muted-foreground">Show:</span>
      {SCENARIOS.map(([s, label]) => (
        <a key={s} href={`/preview/scenario?s=${s}&back=${encodeURIComponent(pathname)}`} className="underline underline-offset-2">
          {label}
        </a>
      ))}
    </div>
  );
}
