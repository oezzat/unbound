import "server-only";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { logger } from "@/server/logger";
import { inngest } from "../client";
import { eventSchemas } from "../events";

/**
 * Records that the user's workspace is ready after onboarding.
 * Idempotent: keyed on the user id, so a retried or duplicate event writes once.
 * Later milestones extend this (e.g. offer to turn objectives into goals).
 */
export const onboardingCompleted = inngest.createFunction(
  {
    id: "onboarding-completed",
    triggers: [{ event: "user/onboarding.completed" }],
    retries: 4,
    idempotency: "event.data.userId",
  },
  async ({ event, step }) => {
    const data = eventSchemas["user/onboarding.completed"].parse(event.data);
    await step.run("record-workspace-ready", async () => {
      const db = createSupabaseServiceClient();
      const { error } = await db.from("audit_logs").insert({
        user_id: data.userId, // explicit user scoping for service-role writes
        actor: "system:jobs.onboarding-completed",
        action: "workspace.ready",
        subject_type: "profile",
        subject_id: data.userId,
        after: { objective_count: data.objectiveCount },
      });
      if (error) throw new Error(`audit insert failed: ${error.code}`);
      logger.info({ job: "onboarding-completed", user_id: data.userId }, "workspace ready");
    });
    return { ok: true };
  },
);
