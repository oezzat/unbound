"use client";

import { useEffect } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Calm, recoverable failure: says what happened, offers a retry, keeps navigation usable. */
export default function WorkspaceError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="grid justify-items-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center">
      <TriangleAlert className="text-state-blocked size-6" aria-hidden />
      <h1 className="text-lg font-semibold">This page didn’t load</h1>
      <p className="text-muted-foreground max-w-sm text-sm text-pretty">
        Your goals and plans are safe. This is usually a brief connection problem, so trying again often works.
      </p>
      <Button onClick={() => retry()} className="mt-1">
        <RotateCw aria-hidden /> Try again
      </Button>
      {error.digest ? <p className="text-muted-foreground text-xs">Reference {error.digest}</p> : null}
    </div>
  );
}
