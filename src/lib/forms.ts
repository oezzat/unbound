import { startTransition, type FormEvent } from "react";

/**
 * Submit a form to a useActionState action without React's automatic form reset,
 * so the user's input survives a validation error.
 */
export function submitPreservingValues(action: (form: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => action(form));
  };
}
