import "server-only";
import { randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { AppError, toErrorResult, type ActionResult } from "./errors";
import { logger } from "./logger";

/**
 * Wrap a server action body: assigns an error id, logs unexpected failures with
 * context, and returns a typed ActionResult instead of throwing to the client.
 * Next.js control-flow errors (redirect, notFound) are re-thrown.
 */
export async function runAction<T>(name: string, fn: () => Promise<T>): Promise<ActionResult<T>> {
  const errorId = randomUUID();
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    unstable_rethrow(err);
    const expected = err instanceof AppError && err.status < 500;
    const log = logger.child({ action: name, error_id: errorId });
    if (expected) log.info({ code: (err as AppError).code }, "action rejected");
    else log.error({ err }, "action failed");
    return toErrorResult(err, errorId);
  }
}
