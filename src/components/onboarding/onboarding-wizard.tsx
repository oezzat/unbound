"use client";

import { useActionState, useMemo, useState, useSyncExternalStore } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { FieldError, FormField } from "@/components/form-field";
import { cn } from "@/lib/utils";
import { submitPreservingValues } from "@/lib/forms";
import { completeOnboardingAction } from "@/server/onboarding/actions";
import { FIELD_STEP } from "@/server/onboarding/schema";
import type { ActionResult } from "@/server/errors";

const noopSubscribe = () => () => {};

type State = ActionResult<{ message: string }> | null;

const DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

const STYLES = [
  { value: "concise", label: "Concise", description: "Short and to the point." },
  { value: "detailed", label: "Detailed", description: "Full context and reasoning." },
  { value: "encouraging", label: "Encouraging", description: "Supportive, celebrates progress." },
  { value: "direct", label: "Direct", description: "Blunt about what needs doing." },
];

const STEPS = [
  { title: "About you", description: "So dates and reminders land at the right time." },
  { title: "Your week", description: "When you work and how much time you can give your goals." },
  { title: "How I talk to you", description: "Pick the tone you'd like from UNBOUND." },
  { title: "What you want to achieve", description: "Your primary objectives. You'll turn them into goals next." },
];

export type OnboardingDefaults = {
  displayName: string;
  timezone: string;
  workingHoursStart: string;
  workingHoursEnd: string;
  workingDays: number[];
  weeklyAvailableHours: string;
  communicationStyle: string;
  objectives: string[];
};

export function OnboardingWizard({ defaults, timezones }: { defaults: OnboardingDefaults; timezones: string[] }) {
  const [step, setStep] = useState(0);
  const [state, action, pending] = useActionState<State, FormData>(async (prev, form) => {
    const result = await completeOnboardingAction(prev, form);
    // After a failed submit, jump to the first step that has an error.
    if (!result.ok && result.error.fieldErrors) {
      const steps = Object.keys(result.error.fieldErrors)
        .map((k) => FIELD_STEP[k.split(".")[0]])
        .filter((s): s is number => s !== undefined);
      if (steps.length) setStep(Math.min(...steps));
    }
    return result;
  }, null);
  const detectedTz = useSyncExternalStore(
    noopSubscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    () => null,
  );
  const [chosenTz, setChosenTz] = useState<string | null>(null);
  // Use the browser's zone when the profile still has the default.
  const timezone = chosenTz ?? (defaults.timezone === "UTC" && detectedTz ? detectedTz : defaults.timezone);
  const setTimezone = setChosenTz;
  const [objectives, setObjectives] = useState<string[]>(defaults.objectives.length ? defaults.objectives : [""]);
  const errors = state && !state.ok ? state.error.fieldErrors : undefined;

  const tzOptions = useMemo(
    () => (timezones.includes(timezone) ? timezones : [timezone, ...timezones]),
    [timezone, timezones],
  );
  const fe = (name: string) => errors?.[name] ?? errors?.[`${name}.0`];
  const last = step === STEPS.length - 1;

  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          Step {step + 1} of {STEPS.length}
        </p>
        <CardTitle className="text-xl">{STEPS[step].title}</CardTitle>
        <CardDescription>{STEPS[step].description}</CardDescription>
        <div className="mt-2 flex gap-1" aria-hidden>
          {STEPS.map((_, i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={submitPreservingValues(action)} className="grid gap-6" noValidate>
          {state && !state.ok && !errors ? <Alert variant="destructive">{state.error.message}</Alert> : null}

          {/* Step 1 */}
          <fieldset className={cn("grid gap-4", step !== 0 && "hidden")}>
            <FormField name="displayName" label="What should I call you?" defaultValue={defaults.displayName} autoComplete="given-name" errors={fe("displayName")} />
            <div className="grid gap-2">
              <Label htmlFor="timezone">Time zone</Label>
              <NativeSelect id="timezone" name="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} aria-invalid={fe("timezone") ? true : undefined}>
                {tzOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replaceAll("_", " ")}
                  </option>
                ))}
              </NativeSelect>
              <FieldError id="timezone-error" errors={fe("timezone")} />
            </div>
          </fieldset>

          {/* Step 2 */}
          <fieldset className={cn("grid gap-4", step !== 1 && "hidden")}>
            <div className="grid gap-2">
              <span className="text-sm font-medium">Working days</span>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((d) => (
                  <label key={d.value} className="has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-ring/50 cursor-pointer rounded-md border px-3 py-1.5 text-sm has-[:focus-visible]:ring-[3px]">
                    <input type="checkbox" name="workingDays" value={d.value} defaultChecked={defaults.workingDays.includes(d.value)} className="sr-only" />
                    {d.label}
                  </label>
                ))}
              </div>
              <FieldError id="workingDays-error" errors={fe("workingDays")} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <FormField name="workingHoursStart" label="Day starts" type="time" defaultValue={defaults.workingHoursStart} errors={fe("workingHoursStart")} />
              <FormField name="workingHoursEnd" label="Day ends" type="time" defaultValue={defaults.workingHoursEnd} errors={fe("workingHoursEnd")} />
            </div>
            <FormField
              name="weeklyAvailableHours"
              label="Hours per week for your goals"
              type="number"
              inputMode="decimal"
              min={1}
              max={100}
              step={0.5}
              defaultValue={defaults.weeklyAvailableHours}
              hint="Time outside your day job and commitments. You can change this any time."
              errors={fe("weeklyAvailableHours")}
            />
          </fieldset>

          {/* Step 3 */}
          <fieldset className={cn("grid gap-3", step !== 2 && "hidden")}>
            <legend className="sr-only">Communication style</legend>
            {STYLES.map((s) => (
              <label key={s.value} className="has-[:checked]:border-primary has-[:checked]:bg-accent flex cursor-pointer items-start gap-3 rounded-lg border p-3">
                <input type="radio" name="communicationStyle" value={s.value} defaultChecked={defaults.communicationStyle === s.value} className="accent-primary mt-1" />
                <span>
                  <span className="block text-sm font-medium">{s.label}</span>
                  <span className="text-muted-foreground block text-sm">{s.description}</span>
                </span>
              </label>
            ))}
            <FieldError id="communicationStyle-error" errors={fe("communicationStyle")} />
          </fieldset>

          {/* Step 4 */}
          <fieldset className={cn("grid gap-3", step !== 3 && "hidden")}>
            {objectives.map((value, i) => (
              <div key={i} className="flex gap-2">
                <Label htmlFor={`objective-${i}`} className="sr-only">
                  Objective {i + 1}
                </Label>
                <Input
                  id={`objective-${i}`}
                  name="objectives"
                  value={value}
                  maxLength={200}
                  placeholder={i === 0 ? "e.g. Run my first 10K by March" : "Another objective"}
                  onChange={(e) => setObjectives((list) => list.map((o, j) => (j === i ? e.target.value : o)))}
                />
                {objectives.length > 1 ? (
                  <Button type="button" variant="ghost" aria-label={`Remove objective ${i + 1}`} onClick={() => setObjectives((l) => l.filter((_, j) => j !== i))}>
                    Remove
                  </Button>
                ) : null}
              </div>
            ))}
            {objectives.length < 5 ? (
              <Button type="button" variant="outline" className="justify-self-start" onClick={() => setObjectives((l) => [...l, ""])}>
                Add another
              </Button>
            ) : null}
            <FieldError id="objectives-error" errors={fe("objectives")} />
          </fieldset>

          <div className="flex justify-between gap-2">
            <Button type="button" variant="ghost" onClick={() => setStep((s) => s - 1)} disabled={step === 0} className={step === 0 ? "invisible" : undefined}>
              Back
            </Button>
            {last ? (
              // Distinct keys: React must not morph the Continue button into this submit button
              // mid-click, or the click's default action would submit the form early.
              <Button key="submit" type="submit" disabled={pending}>
                {pending ? "Saving…" : "Finish setup"}
              </Button>
            ) : (
              <Button key="continue" type="button" onClick={() => setStep((s) => s + 1)}>
                Continue
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
