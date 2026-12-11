"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/form-field";
import type { ActionResult } from "@/server/errors";
import { submitPreservingValues } from "@/lib/forms";
import {
  requestPasswordResetAction,
  signInAction,
  signUpAction,
  updatePasswordAction,
} from "@/server/auth/actions";

type State = ActionResult<{ message: string }> | null;

function Status({ state }: { state: State }) {
  if (!state) return null;
  if (state.ok) return state.data.message ? <Alert variant="success">{state.data.message}</Alert> : null;
  return <Alert variant="destructive">{state.error.message}</Alert>;
}

const fe = (state: State, name: string) => (state && !state.ok ? state.error.fieldErrors?.[name] : undefined);

export function SignInForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<State, FormData>(signInAction, null);
  return (
    <form onSubmit={submitPreservingValues(action)} className="grid gap-4" noValidate>
      <Status state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <FormField name="email" label="Email" type="email" autoComplete="email" required errors={fe(state, "email")} />
      <FormField
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        errors={fe(state, "password")}
      />
      <div className="flex justify-end text-sm">
        <Link href="/forgot-password" className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

export function SignUpForm() {
  const [state, action, pending] = useActionState<State, FormData>(signUpAction, null);
  if (state?.ok) return <Status state={state} />;
  return (
    <form onSubmit={submitPreservingValues(action)} className="grid gap-4" noValidate>
      <Status state={state} />
      <FormField name="displayName" label="Name" autoComplete="name" errors={fe(state, "displayName")} />
      <FormField name="email" label="Email" type="email" autoComplete="email" required errors={fe(state, "email")} />
      <FormField
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        hint="At least 8 characters, with a letter and a number."
        errors={fe(state, "password")}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<State, FormData>(requestPasswordResetAction, null);
  if (state?.ok) return <Status state={state} />;
  return (
    <form onSubmit={submitPreservingValues(action)} className="grid gap-4" noValidate>
      <Status state={state} />
      <FormField name="email" label="Email" type="email" autoComplete="email" required errors={fe(state, "email")} />
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const [state, action, pending] = useActionState<State, FormData>(updatePasswordAction, null);
  return (
    <form onSubmit={submitPreservingValues(action)} className="grid gap-4" noValidate>
      <Status state={state} />
      <FormField
        name="password"
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        hint="At least 8 characters, with a letter and a number."
        errors={fe(state, "password")}
      />
      <FormField
        name="confirm"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        required
        errors={fe(state, "confirm")}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Update password"}
      </Button>
    </form>
  );
}
