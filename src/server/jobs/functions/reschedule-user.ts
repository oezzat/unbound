import "server-only";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { explainerProvider } from "@/server/ai/provider";
import { logger } from "@/server/logger";
import { runSchedule } from "@/server/scheduling/service";
import { localMinuteOfDay } from "@/server/scheduling/time";
import { inngest } from "../client";
import { eventSchemas } from "../events";

/**
 * Recalculates a person's remaining plan (docs/ARCHITECTURE.md §7.1 "Reschedule").
 * Debounced 5 s and one at a time per user, so a burst of edits produces one run on
 * the latest state. The engine is deterministic; the only model call words the
 * explanation, and it falls back to a deterministic one.
 */
export const rescheduleUser = inngest.createFunction(
  {
    id: "reschedule-user",
    triggers: [{ event: "schedule/requested" }],
    retries: 4,
    debounce: { key: "event.data.userId", period: "5s" },
    concurrency: { key: "event.data.userId", limit: 1 },
  },
  async ({ event, step }) => {
    const data = eventSchemas["schedule/requested"].parse(event.data);
    const outcome = await step.run("schedule", async () => {
      const db = createSupabaseServiceClient();
      const { data: prefs } = await db.from("user_preferences").select("communication_style").eq("user_id", data.userId).maybeSingle();
      const { runId, result } = await runSchedule(db, data.userId, {
        now: new Date(),
        trigger: data.reason,
        provider: explainerProvider(),
        style: prefs?.communication_style,
      });
      const infeasible = result.goals.filter((g) => g.status === "infeasible").length;
      logger.info({ job: "reschedule-user", user_id: data.userId, run_id: runId, blocks: result.blocks.length, infeasible }, "schedule applied");
      return { runId, blocks: result.blocks.length, infeasible };
    });
    return outcome;
  },
);

/**
 * Hourly: reschedule everyone for whom it's just past local midnight, so overdue
 * work, missed blocks and the new day are reflected (PRD FR-SCH-3 day rollover).
 */
export const scheduleDayRollover = inngest.createFunction(
  { id: "schedule-day-rollover", triggers: [{ cron: "5 * * * *" }], retries: 2 },
  async ({ step }) => {
    const users = await step.run("find-users-at-midnight", async () => {
      const db = createSupabaseServiceClient();
      const goals = await db.from("goals").select("user_id").eq("status", "active");
      if (goals.error) throw new Error(`goal query failed: ${goals.error.code}`);
      const userIds = [...new Set((goals.data ?? []).map((g) => g.user_id))];
      const now = Date.now();
      const ids = new Set<string>();
      for (let i = 0; i < userIds.length; i += 500) {
        const profiles = await db.from("profiles").select("user_id, timezone").in("user_id", userIds.slice(i, i + 500));
        if (profiles.error) throw new Error(`profile query failed: ${profiles.error.code}`);
        for (const p of profiles.data ?? []) if (localMinuteOfDay(now, p.timezone) < 60) ids.add(p.user_id);
      }
      return [...ids];
    });
    if (users.length) {
      await step.sendEvent(
        "request-schedules",
        users.map((userId) => ({ name: "schedule/requested", data: { userId, reason: "day_rollover" } })),
      );
    }
    return { users: users.length };
  },
);
