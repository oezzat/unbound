import "server-only";
import { sendEvent } from "@/server/jobs/client";
import type { EventPayload } from "@/server/jobs/events";
import { logger } from "@/server/logger";

type Reason = EventPayload<"schedule/requested">["data"]["reason"];

/**
 * Ask the background scheduler to recalculate. Never fails the caller: a lost
 * request is caught by the next change or the nightly rollover.
 */
export async function requestReschedule(userId: string, reason: Reason): Promise<void> {
  try {
    await sendEvent({ name: "schedule/requested", data: { userId, reason } });
  } catch (err) {
    logger.warn({ err, reason }, "could not enqueue reschedule");
  }
}
