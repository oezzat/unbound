import { ZodError } from "zod";

export type ErrorCode =
  | "validation"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "external_service"
  | "internal";

const STATUS: Record<ErrorCode, number> = {
  validation: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  external_service: 502,
  internal: 500,
};

/** Base application error. `message` is always safe to show to the user. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fieldErrors?: Record<string, string[]>;
  readonly cause?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    opts: { fieldErrors?: Record<string, string[]>; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.fieldErrors = opts.fieldErrors;
    this.cause = opts.cause;
  }
}

export const ValidationError = (message: string, fieldErrors?: Record<string, string[]>) =>
  new AppError("validation", message, { fieldErrors });
export const UnauthenticatedError = () => new AppError("unauthenticated", "Please sign in to continue.");
export const NotFoundError = (what = "That item") => new AppError("not_found", `${what} was not found.`);
export const ConflictError = (message = "This changed since you loaded it. Refresh and try again.") =>
  new AppError("conflict", message);

export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string; fieldErrors?: Record<string, string[]>; errorId?: string } };

export function zodFieldErrors(error: ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/** Map Postgres / PostgREST errors raised by our SQL functions to AppErrors. */
export function fromPostgresError(err: { code?: string; message?: string; details?: string }): AppError {
  switch (err.code) {
    case "28000":
      return UnauthenticatedError();
    case "22023":
    case "23514":
    case "22P02":
      return ValidationError("Some values are not valid.");
    case "23505":
      return ConflictError("That already exists.");
    case "40001":
      return ConflictError();
    case "42501":
      return new AppError("forbidden", "You don't have access to that.");
    case "P0002":
      return NotFoundError();
    default:
      return new AppError("internal", "Something went wrong. Please try again.", { cause: err });
  }
}

/** Convert any thrown value into a user-safe ActionResult error. */
export function toErrorResult(err: unknown, errorId: string): ActionResult<never> {
  if (err instanceof AppError) {
    return {
      ok: false,
      error: { code: err.code, message: err.message, fieldErrors: err.fieldErrors, errorId },
    };
  }
  if (err instanceof ZodError) {
    return {
      ok: false,
      error: { code: "validation", message: "Please fix the highlighted fields.", fieldErrors: zodFieldErrors(err), errorId },
    };
  }
  return { ok: false, error: { code: "internal", message: "Something went wrong. Please try again.", errorId } };
}
