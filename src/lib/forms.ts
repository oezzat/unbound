import { startTransition, type FormEvent } from "react";

/**
 * Submit a form to a useActionState action without React's automatic form reset,
 * so the user's input survives a validation error.
 */
export function submitPreservingValues(action: (form: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Include the clicked button's name/value, as a native submission would.
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const form = new FormData(event.currentTarget, submitter instanceof HTMLButtonElement && submitter.name ? submitter : null);
    startTransition(() => action(form));
  };
}
