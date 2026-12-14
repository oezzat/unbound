"use client";

import { useActionState } from "react";
import Link from "next/link";
import { LoaderCircle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/server/errors";
import { retryInterpretationAction } from "@/server/intake/actions";

/** When UNBOUND couldn't read the goal: try again, or plan it by hand (PRD FS-GOL-3). */
export function RetryPanel({ intakeId, goalId, message, canRetry }: { intakeId: string; goalId: string; message: string; canRetry: boolean }) {
  const [state, run, pending] = useActionState<ActionResult<{ status: string }> | null, FormData>(retryInterpretationAction, null);
  return (
    <div className="bg-raised grid gap-4 rounded-2xl border p-5 shadow-xs sm:p-6" role="status">
      <div className="grid gap-1">
        <p className="font-medium">UNBOUND couldn&apos;t read this goal</p>
        <p className="text-muted-foreground text-sm">{message} Your words are saved.</p>
      </div>
      {state && !state.ok ? (
        <p role="alert" className="text-destructive text-sm">
          {state.error.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canRetry ? (
          <form action={run}>
            <input type="hidden" name="intakeId" value={intakeId} />
            <Button type="submit" disabled={pending}>
              {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <RotateCw aria-hidden />}
              {pending ? "Reading your goal…" : "Try again"}
            </Button>
          </form>
        ) : null}
        <Button variant="outline" asChild>
          <Link href={`/goals/${goalId}`}>Plan it myself</Link>
        </Button>
      </div>
    </div>
  );
}
