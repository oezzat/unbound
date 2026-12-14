"use client";

import { useActionState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitPreservingValues } from "@/lib/forms";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/server/errors";
import { approveIntakeAction } from "@/server/intake/actions";
import type { Interpretation, Source } from "@/server/intake/schema";
import { SourceBadge } from "./parts";

type Result = ActionResult<{ goalId: string }> | null;

function Field({
  name,
  label,
  source,
  hint,
  errors,
  children,
}: {
  name: string;
  label: string;
  source?: Source;
  hint?: string;
  errors?: string[];
  children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = `review-${name}`;
  const error = errors?.[0];
  return (
    <div className="grid content-start gap-1.5">
      <div className="flex min-h-5 items-center gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {source ? <SourceBadge source={source} /> : null}
      </div>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? `${id}-error` : hint ? `${id}-hint` : undefined,
      })}
      {error ? (
        <p id={`${id}-error`} className="text-destructive text-sm">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const listSource = (items: { source: Source }[]): Source | undefined =>
  items.some((i) => i.source === "assumed") ? "assumed" : items.some((i) => i.source === "inferred") ? "inferred" : undefined;

/**
 * The interpreted goal, every part editable. Approving commits the goal (with the
 * user's edits) and moves it to planning; nothing is saved to the goal before this.
 */
export function ReviewForm({
  intakeId,
  revision,
  interpretation: i,
  needsAcknowledgement,
  disabled,
}: {
  intakeId: string;
  revision: number;
  interpretation: Interpretation;
  needsAcknowledgement: boolean;
  disabled?: boolean;
}) {
  const [state, run, pending] = useActionState<Result, FormData>(approveIntakeAction, null);
  const errors = state && !state.ok ? state.error.fieldErrors : undefined;
  const showAck = needsAcknowledgement || Boolean(errors?.acknowledgeRisk);
  const lines = (xs: string[]) => xs.join("\n");
  const text = "min-h-20";

  return (
    <form onSubmit={submitPreservingValues(run)} noValidate className="grid gap-6">
      <input type="hidden" name="intakeId" value={intakeId} />
      <input type="hidden" name="revision" value={revision} />

      <div className="bg-raised grid gap-5 rounded-2xl border p-5 shadow-xs sm:p-6">
        <Field name="title" label="Goal" errors={errors?.title}>
          {(p) => <Input {...p} name="title" defaultValue={i.title} maxLength={200} className="text-base font-medium" />}
        </Field>
        <Field name="desiredOutcome" label="Desired outcome" source={i.desiredOutcome.source} errors={errors?.desiredOutcome}>
          {(p) => <Textarea {...p} name="desiredOutcome" defaultValue={i.desiredOutcome.value ?? ""} maxLength={2000} className={text} />}
        </Field>
        <Field
          name="criteria"
          label="Done when"
          source={listSource(i.successCriteria)}
          hint="One per line. These are how you'll know the goal is achieved."
          errors={errors?.criteria}
        >
          {(p) => <Textarea {...p} name="criteria" defaultValue={lines(i.successCriteria.map((c) => c.description))} className={text} />}
        </Field>
        <Field name="motivation" label="Why it matters" source={i.motivation.source} hint="Optional. Useful when motivation dips." errors={errors?.motivation}>
          {(p) => <Textarea {...p} name="motivation" defaultValue={i.motivation.value ?? ""} maxLength={2000} className="min-h-14" />}
        </Field>
      </div>

      <div className="bg-raised grid gap-5 rounded-2xl border p-5 shadow-xs sm:grid-cols-3 sm:p-6">
        <Field
          name="targetDate"
          label="Target date"
          source={i.deadline.source}
          hint={i.deadline.statedAs ? `You said “${i.deadline.statedAs}”.` : "Leave empty for no fixed date."}
          errors={errors?.targetDate}
        >
          {(p) => <Input {...p} type="date" name="targetDate" defaultValue={i.deadline.date ?? ""} />}
        </Field>
        <Field name="hoursPerWeek" label="Hours a week" source={i.availableTime.source} errors={errors?.hoursPerWeek}>
          {(p) => (
            <Input {...p} name="hoursPerWeek" inputMode="decimal" defaultValue={i.availableTime.hoursPerWeek?.toString() ?? ""} />
          )}
        </Field>
        <Field name="budgetAmount" label="Budget" source={i.budget.source} hint="Leave empty for no set budget." errors={errors?.budgetAmount}>
          {(p) => (
            <div className="flex gap-2">
              <Input {...p} name="budgetAmount" inputMode="decimal" defaultValue={i.budget.amount?.toString() ?? ""} className="min-w-0" />
              <Input
                name="budgetCurrency"
                aria-label="Currency"
                defaultValue={i.budget.currency ?? ""}
                placeholder="USD"
                maxLength={8}
                className="w-20 uppercase"
              />
            </div>
          )}
        </Field>
      </div>

      <div className="bg-raised grid gap-5 rounded-2xl border p-5 shadow-xs sm:grid-cols-2 sm:p-6">
        <Field name="resources" label="What you already have" source={listSource(i.existingResources)} hint="One per line." errors={errors?.resources}>
          {(p) => <Textarea {...p} name="resources" defaultValue={lines(i.existingResources.map((x) => x.text))} className={text} />}
        </Field>
        <Field name="experience" label="Relevant experience" source={listSource(i.relevantExperience)} hint="One per line." errors={errors?.experience}>
          {(p) => <Textarea {...p} name="experience" defaultValue={lines(i.relevantExperience.map((x) => x.text))} className={text} />}
        </Field>
        <Field name="constraints" label="Constraints" source={listSource(i.constraints)} hint="One per line." errors={errors?.constraints}>
          {(p) => <Textarea {...p} name="constraints" defaultValue={lines(i.constraints.map((x) => x.text))} className={text} />}
        </Field>
        <Field name="risks" label="Risks" hint="One per line. The plan will work around these." errors={errors?.risks}>
          {(p) => <Textarea {...p} name="risks" defaultValue={lines(i.risks.map((r) => r.description))} className={text} />}
        </Field>
      </div>

      {showAck ? (
        <label
          className={cn(
            "flex items-start gap-3 rounded-xl border px-4 py-3 text-sm",
            errors?.acknowledgeRisk ? "border-destructive/60" : "border-state-approval/40 bg-state-approval/8",
          )}
        >
          <input type="checkbox" name="acknowledgeRisk" className="mt-0.5 size-4 accent-current" aria-describedby="ack-error" />
          <span className="grid gap-0.5">
            <span>Keep this deadline anyway. I understand the plan will be very tight.</span>
            {errors?.acknowledgeRisk ? (
              <span id="ack-error" className="text-destructive">
                {errors.acknowledgeRisk[0]}
              </span>
            ) : null}
          </span>
        </label>
      ) : null}

      {state && !state.ok ? (
        <p role="alert" className="text-destructive text-sm">
          {state.error.message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending || disabled}>
          {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Check aria-hidden />}
          {pending ? "Approving…" : "Approve goal"}
        </Button>
        <p className="text-muted-foreground text-sm">Next, UNBOUND drafts a plan for you to approve. Nothing happens until you do.</p>
      </div>
    </form>
  );
}
