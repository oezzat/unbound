import type { z } from "zod";
import { ValidationError, zodFieldErrors } from "./errors";

/** Parse input with a Zod schema, throwing a ValidationError with field messages. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw ValidationError("Please fix the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}
