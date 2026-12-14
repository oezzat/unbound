"use client";

import { useActionState, useId } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitPreservingValues } from "@/lib/forms";
import type { ActionResult } from "@/server/errors";
import { answerQuestionsAction } from "@/server/intake/actions";
import type { ClarifyingQuestion } from "@/server/intake/schema";

type Result = ActionResult<{ status: string }> | null;

function Question({ q, index }: { q: ClarifyingQuestion; index: number }) {
  const id = useId();
  return (
    <fieldset className="grid gap-3" aria-describedby={`${id}-why ${id}-skip`}>
      <legend className="text-[0.9375rem] font-medium">
        <span className="text-muted-foreground mr-2 tabular-nums">{index + 1}.</span>
        {q.question}
      </legend>
      <p id={`${id}-why`} className="text-muted-foreground -mt-1 text-sm">
        {q.whyItMatters}
      </p>
      {q.options.length ? (
        <div className="flex flex-wrap gap-2">
          {q.options.map((o) => (
            <label
              key={o}
              className="has-[:checked]:bg-foreground has-[:checked]:text-background has-[:checked]:border-foreground has-[:focus-visible]:ring-ring/50 hover:bg-accent/50 inline-flex h-8 cursor-pointer items-center rounded-full border px-3 text-sm has-[:focus-visible]:ring-[3px]"
            >
              <input type="radio" name={`answer:${q.id}`} value={o} className="sr-only" />
              {o}
            </label>
          ))}
        </div>
      ) : null}
      <Input
        name={`answer:${q.id}`}
        aria-label={q.options.length ? `${q.question} (in your own words)` : q.question}
        placeholder={q.options.length ? "Or answer in your own words" : "Your answer"}
        maxLength={1000}
      />
      <p id={`${id}-skip`} className="text-muted-foreground text-xs">
        If you skip this: {q.assumptionIfSkipped}
      </p>
    </fieldset>
  );
}

/** The few questions whose answers change the plan. Any can be skipped. */
export function QuestionsForm({ intakeId, revision, questions }: { intakeId: string; revision: number; questions: ClarifyingQuestion[] }) {
  const [state, run, pending] = useActionState<Result, FormData>(answerQuestionsAction, null);
  return (
    <form onSubmit={submitPreservingValues(run)} className="bg-raised grid gap-6 rounded-2xl border p-5 shadow-xs sm:p-6">
      <input type="hidden" name="intakeId" value={intakeId} />
      <input type="hidden" name="revision" value={revision} />
      {questions.map((q, i) => (
        <Question key={q.id} q={q} index={i} />
      ))}
      {state && !state.ok ? (
        <p role="alert" className="text-destructive text-sm">
          {state.error.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
          {pending ? "Updating your goal…" : "Continue"}
        </Button>
        <Button type="submit" name="intent" value="skip" variant="ghost" disabled={pending}>
          Skip, use the assumptions
        </Button>
      </div>
    </form>
  );
}
