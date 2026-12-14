import "server-only";
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fromPostgresError } from "@/server/errors";
import { requireOnboardedAccount } from "@/server/auth/session";
import type { Row, ViewRow } from "@/server/repo/types";
import { isPreviewMode } from "./preview";

/**
 * Where the read models get their rows. In normal operation every read goes through
 * the signed-in user's Supabase client, so row-level security scopes it. Local preview
 * mode (see preview.ts) substitutes sample rows with the same shapes.
 */
export interface Source {
  account(): Promise<{ userLabel: string; displayName: string | null; timezone: string; objectives: string[] }>;
  goals(): Promise<Row<"goals">[]>;
  milestones(): Promise<Row<"milestones">[]>;
  tasks(): Promise<Row<"tasks">[]>;
  readiness(): Promise<ViewRow<"task_readiness">[]>;
  dependencies(): Promise<Row<"task_dependencies">[]>;
  criteria(): Promise<Row<"criteria">[]>;
  agentRuns(): Promise<Row<"agent_runs">[]>;
  agentActions(runIds: string[]): Promise<Row<"agent_actions">[]>;
  pendingApprovals(): Promise<Row<"approval_requests">[]>;
  resources(taskId: string): Promise<Row<"task_resources">[]>;
  artifacts(): Promise<Row<"task_artifacts">[]>;
  conversations(): Promise<Row<"conversations">[]>;
  messages(conversationId: string): Promise<Row<"messages">[]>;
  schedules(fromIso: string, toIso: string): Promise<Row<"task_schedules">[]>;
}

function rows<T>(res: { data: T[] | null; error: { code?: string; message?: string } | null }): T[] {
  if (res.error) throw fromPostgresError(res.error);
  return res.data ?? [];
}

/** Recent agent runs shown in the interface. Older history lives in the audit log. */
const RUN_LIMIT = 50;

function supabaseSource(): Source {
  const db = cache(createSupabaseServerClient);
  return {
    async account() {
      const { user, profile, preferences } = await requireOnboardedAccount();
      return {
        userLabel: user.email ?? "Signed in",
        displayName: profile.display_name,
        timezone: profile.timezone,
        objectives: preferences.primary_objectives,
      };
    },
    goals: async () => rows(await (await db()).from("goals").select().order("priority").order("created_at")),
    milestones: async () => rows(await (await db()).from("milestones").select().order("position").order("target_date")),
    tasks: async () =>
      rows(
        await (await db())
          .from("tasks")
          .select()
          .neq("status", "cancelled")
          .order("due_at", { nullsFirst: false })
          .order("priority")
          .order("created_at"),
      ),
    readiness: async () => rows(await (await db()).from("task_readiness").select()),
    dependencies: async () => rows(await (await db()).from("task_dependencies").select()),
    criteria: async () => rows(await (await db()).from("criteria").select().order("created_at")),
    agentRuns: async () =>
      rows(await (await db()).from("agent_runs").select().order("created_at", { ascending: false }).limit(RUN_LIMIT)),
    agentActions: async (runIds) =>
      runIds.length
        ? rows(await (await db()).from("agent_actions").select().in("agent_run_id", runIds).order("seq"))
        : [],
    pendingApprovals: async () =>
      rows(
        await (await db())
          .from("approval_requests")
          .select()
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false }),
      ),
    resources: async (taskId) =>
      rows(await (await db()).from("task_resources").select().eq("task_id", taskId).eq("excluded", false).order("created_at")),
    artifacts: async () => rows(await (await db()).from("task_artifacts").select().order("created_at", { ascending: false })),
    conversations: async () => rows(await (await db()).from("conversations").select().order("updated_at", { ascending: false })),
    messages: async (conversationId) =>
      rows(await (await db()).from("messages").select().eq("conversation_id", conversationId).order("created_at")),
    schedules: async (fromIso, toIso) =>
      rows(
        await (await db())
          .from("task_schedules")
          .select()
          .gte("starts_at", fromIso)
          .lt("starts_at", toIso)
          .order("starts_at"),
      ),
  };
}

/** One source per request; each method's result is cached for the request. */
export const getSource = cache(async (): Promise<Source> => {
  if (isPreviewMode()) {
    const { cookies } = await import("next/headers");
    const { PREVIEW_COOKIE } = await import("./preview-scenario");
    const { previewSource } = await import("./fixtures");
    const scenario = (await cookies()).get(PREVIEW_COOKIE)?.value;
    return previewSource(scenario === "empty" || scenario === "error" ? scenario : "sample");
  }
  const s = supabaseSource();
  const memo = <K extends keyof Source>(k: K) => cache(s[k]) as Source[K];
  return {
    account: memo("account"),
    goals: memo("goals"),
    milestones: memo("milestones"),
    tasks: memo("tasks"),
    readiness: memo("readiness"),
    dependencies: memo("dependencies"),
    criteria: memo("criteria"),
    agentRuns: memo("agentRuns"),
    agentActions: s.agentActions,
    pendingApprovals: memo("pendingApprovals"),
    resources: s.resources,
    artifacts: memo("artifacts"),
    conversations: memo("conversations"),
    messages: s.messages,
    schedules: s.schedules,
  };
});
