"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { ArrowUp, LoaderCircle } from "lucide-react";
import { submitPreservingValues } from "@/lib/forms";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/server/errors";
import { captureIntentAction, sendMessageAction } from "@/server/workspace/actions";

type Result = ActionResult<unknown> | null;

/**
 * The conversational input at the center of UNBOUND. Enter sends, Shift+Enter adds a
 * line. The typed text survives errors; it clears only after a message is saved.
 */
function ComposerForm({
  action,
  field,
  placeholder,
  label,
  hint,
  hidden,
  size = "lg",
  autoFocus,
  clearOnSuccess,
}: {
  action: (prev: Result, form: FormData) => Promise<Result>;
  field: string;
  placeholder: string;
  label: string;
  hint?: React.ReactNode;
  hidden?: Record<string, string>;
  size?: "lg" | "md";
  autoFocus?: boolean;
  clearOnSuccess?: boolean;
}) {
  const [state, run, pending] = useActionState<Result, FormData>(action, null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const error = state && !state.ok ? (state.error.fieldErrors?.[field]?.[0] ?? state.error.message) : null;

  useEffect(() => {
    if (state?.ok && clearOnSuccess && ref.current) {
      ref.current.value = "";
      ref.current.focus();
    }
  }, [state, clearOnSuccess]);

  return (
    <form ref={formRef} onSubmit={submitPreservingValues(run)} noValidate className="grid gap-2">
      {hidden ? Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />) : null}
      <div
        className={cn(
          "bg-raised focus-within:border-ring focus-within:ring-ring/30 relative rounded-2xl border shadow-xs transition-shadow focus-within:ring-[3px]",
          error && "border-destructive/60",
        )}
      >
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <textarea
          id={id}
          ref={ref}
          name={field}
          rows={1}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          maxLength={field === "intent" ? 2000 : 20000}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              formRef.current?.requestSubmit();
            }
          }}
          className={cn(
            "placeholder:text-muted-foreground/80 block field-sizing-content max-h-60 w-full resize-none bg-transparent pr-14 outline-none",
            size === "lg" ? "min-h-14 px-5 py-4 text-lg" : "min-h-12 px-4 py-3 text-[0.9375rem]",
          )}
        />
        <button
          type="submit"
          disabled={pending}
          aria-label={pending ? "Sending" : "Send"}
          className={cn(
            "bg-primary text-primary-foreground focus-visible:ring-ring/50 absolute right-2.5 inline-flex items-center justify-center rounded-full outline-none hover:opacity-90 focus-visible:ring-[3px] disabled:opacity-60",
            size === "lg" ? "bottom-3 size-9" : "bottom-2 size-8",
          )}
        >
          {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <ArrowUp className="size-4" aria-hidden />}
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-destructive px-1 text-sm">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground px-1 text-xs">
          {hint}
        </p>
      ) : null}
    </form>
  );
}

export function IntentComposer({ autoFocus, size }: { autoFocus?: boolean; size?: "lg" | "md" }) {
  return (
    <ComposerForm
      action={captureIntentAction}
      field="intent"
      label="What do you want to accomplish?"
      placeholder="What do you want to accomplish?"
      hint="Describe it in your own words. UNBOUND turns it into a plan you approve before anything happens."
      autoFocus={autoFocus}
      size={size}
    />
  );
}

export function MessageComposer({ conversationId }: { conversationId: string }) {
  return (
    <ComposerForm
      action={sendMessageAction}
      field="content"
      label="Reply"
      placeholder="Reply…"
      hidden={{ conversationId }}
      size="md"
      clearOnSuccess
    />
  );
}

/** One tap turns an onboarding objective into a goal, through the same path as typing it. */
export function IntentSuggestion({ text }: { text: string }) {
  const [state, run, pending] = useActionState<Result, FormData>(captureIntentAction, null);
  return (
    <li>
      <form action={run} className="flex flex-wrap items-center gap-3 px-4 py-3">
        <input type="hidden" name="intent" value={text} />
        <span className="min-w-0 flex-1 text-[0.9375rem]">{text}</span>
        <button
          type="submit"
          disabled={pending}
          className="text-primary focus-visible:ring-ring/50 shrink-0 rounded-md px-2 py-1 text-sm font-medium outline-none hover:underline focus-visible:ring-[3px] disabled:opacity-60"
          aria-label={`Make “${text}” a goal`}
        >
          {pending ? "Starting…" : "Start this"}
        </button>
        {state && !state.ok ? (
          <span role="alert" className="text-destructive basis-full text-sm">
            {state.error.message}
          </span>
        ) : null}
      </form>
    </li>
  );
}
