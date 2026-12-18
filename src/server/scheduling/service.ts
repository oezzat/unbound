import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import type { LLMProvider } from "@/server/ai/provider";
import { schedule } from "./engine";
import { buildExplanationFacts, explainSchedule, type Explanation } from "./explain";
import { diffResults } from "./recalculate";
import { schedulingInputSchema, type ScheduleResult, type SchedulingInput, type SchedulingInputDraft } from "./types";

/**
 * Loads a person's scheduling state, runs the engine, and writes the result in one
 * transaction (apply_schedule_run). Runs with the service role from the reschedule
 * job, so every query is explicitly scoped to the user.
 */

export const ENGINE_VERSION = "scheduler@1";
type Db = SupabaseClient<Database>;

const ACTIVE_GOALS = ["planning", "active", "paused"];

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`Could not load ${what}: ${res.error.message}`);
  return res.data as T;
}

/** Build the engine input from the database. Pure mapping after the reads. */
export async function loadSchedulingInput(db: Db, userId: string, now: Date): Promise<SchedulingInputDraft> {
  const [profile, prefs, windows, exceptions, goals, milestones, tasks, deps, blocks] = await Promise.all([
    db.from("profiles").select("timezone").eq("user_id", userId).single(),
    db.from("user_preferences").select("working_hours_start, working_hours_end, weekly_available_minutes, max_daily_load_pct, week_starts_on").eq("user_id", userId).single(),
    db.from("availability_windows").select("day_of_week, start_time, end_time").eq("user_id", userId).order("day_of_week").order("start_time"),
    db.from("availability_exceptions").select("starts_at, ends_at, kind, note").eq("user_id", userId).gte("ends_at", now.toISOString()).order("starts_at"),
    db.from("goals").select("id, title, target_date, priority, status").eq("user_id", userId).in("status", ACTIVE_GOALS).order("created_at"),
    db.from("milestones").select("id, goal_id, title, target_date, target_date_locked, position, status").eq("user_id", userId).neq("status", "cancelled").order("position"),
    db
      .from("tasks")
      .select("id, title, goal_id, milestone_id, parent_task_id, status, execution_owner, priority, estimated_human_minutes, estimated_ai_minutes, wait_minutes, start_at, due_at, due_locked, completed_at, started_at, created_at")
      .eq("user_id", userId)
      .order("created_at")
      .order("id"),
    db.from("task_dependencies").select("predecessor_id, successor_id").eq("user_id", userId),
    db.from("task_schedules").select("task_id, starts_at, ends_at, block_type, pinned, status").eq("user_id", userId),
  ]);
  const tz = check(profile, "profile").timezone;
  const p = check(prefs, "preferences");
  const goalRows = check(goals, "goals");
  const goalIds = new Set(goalRows.map((g) => g.id));
  // Paused goals keep their tasks in the graph (others may depend on them) but get no new time.
  const paused = new Set(goalRows.filter((g) => g.status === "paused").map((g) => g.id));
  const taskRows = check(tasks, "tasks").filter((t) => !t.goal_id || goalIds.has(t.goal_id) || t.status === "done");
  const predecessors = new Map<string, string[]>();
  for (const d of check(deps, "dependencies")) predecessors.set(d.successor_id, [...(predecessors.get(d.successor_id) ?? []), d.predecessor_id]);
  const blockRows = check(blocks, "schedule");
  const doneMinutes = new Map<string, number>();
  for (const b of blockRows) {
    if (b.status === "done") doneMinutes.set(b.task_id, (doneMinutes.get(b.task_id) ?? 0) + Math.round((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60_000));
  }
  const exceptionRows = check(exceptions, "availability exceptions");

  return {
    now: now.toISOString(),
    timezone: tz,
    availability: {
      windows: check(windows, "availability").map((w) => ({ dayOfWeek: w.day_of_week, start: w.start_time, end: w.end_time })),
      workingHours: { start: p.working_hours_start, end: p.working_hours_end },
      exceptions: exceptionRows.filter((e) => e.kind !== "commitment").map((e) => ({ startsAt: e.starts_at, endsAt: e.ends_at, kind: e.kind as "unavailable" | "extra" })),
      commitments: exceptionRows.filter((e) => e.kind === "commitment").map((e) => ({ startsAt: e.starts_at, endsAt: e.ends_at, title: e.note })),
      weeklyMinutes: p.weekly_available_minutes,
      maxDailyLoadPct: p.max_daily_load_pct,
      weekStartsOn: p.week_starts_on,
    },
    goals: goalRows.filter((g) => !paused.has(g.id)).map((g) => ({ id: g.id, title: g.title, deadline: g.target_date, priority: g.priority })),
    milestones: check(milestones, "milestones")
      .filter((m) => goalIds.has(m.goal_id) && !paused.has(m.goal_id))
      .map((m) => ({ id: m.id, goalId: m.goal_id, title: m.title, targetDate: m.target_date, locked: m.target_date_locked, position: m.position })),
    tasks: taskRows.map((t) => ({
      id: t.id,
      title: t.title,
      goalId: t.goal_id,
      milestoneId: t.milestone_id,
      parentId: t.parent_task_id,
      status: (t.goal_id && paused.has(t.goal_id) && t.status !== "done" ? "cancelled" : t.status) as SchedulingInput["tasks"][number]["status"],
      executionOwner: t.execution_owner as "human" | "ai" | "collaborative",
      priority: t.priority,
      humanMinutes: t.estimated_human_minutes,
      aiMinutes: t.estimated_ai_minutes,
      doneHumanMinutes: doneMinutes.get(t.id) ?? 0,
      waitMinutes: t.wait_minutes,
      startAt: t.start_at,
      dueAt: t.due_at,
      dueLocked: t.due_locked,
      completedAt: t.completed_at,
      agentStartedAt: t.execution_owner !== "human" && t.status === "in_progress" ? t.started_at : null,
      agentDone: t.status === "awaiting_review",
      predecessors: (predecessors.get(t.id) ?? []).sort(),
    })),
    pins: blockRows
      .filter((b) => b.pinned && b.status !== "done" && b.status !== "missed")
      .map((b) => ({ taskId: b.task_id, startsAt: b.starts_at, endsAt: b.ends_at, blockType: b.block_type as "work" | "review" })),
  };
}

/** The rows apply_schedule_run writes, derived from a result. Pure. */
export function toWritePayload(result: ScheduleResult, input: SchedulingInput) {
  const taskById = new Map(input.tasks.map((t) => [t.id, t]));
  const blocks = result.blocks
    .filter((b) => !b.pinned)
    .map((b) => ({ task_id: b.taskId, starts_at: b.startsAt, ends_at: b.endsAt, block_type: b.blockType }));
  const dues = Object.values(result.tasks)
    .filter((p) => !p.dueLocked && p.recommendedDueAt && (p.state === "scheduled" || p.state === "agent_only"))
    .filter((p) => taskById.get(p.taskId)?.dueAt !== p.recommendedDueAt)
    .map((p) => ({ task_id: p.taskId, due_at: p.recommendedDueAt }));
  const autoTargets = new Map(result.proposals.filter((p) => !p.requiresApproval).map((p) => [p.milestoneId, p.to]));
  const milestones = result.milestones.map((m) => ({ milestone_id: m.milestoneId, risk: m.risk, set_target_date: autoTargets.get(m.milestoneId) ?? null }));
  const infeasible = Object.values(result.tasks)
    .filter((p) => p.unscheduledMinutes > 0 || (p.slackMinutes !== null && p.slackMinutes < 0))
    .map((p) => ({ task_id: p.taskId, shortfall_minutes: p.unscheduledMinutes > 0 ? p.unscheduledMinutes : -(p.slackMinutes ?? 0) }));
  return { blocks, dues, milestones, infeasible };
}

export interface RunOutcome {
  runId: string;
  result: ScheduleResult;
  explanations: Record<string, Explanation>;
}

/**
 * Run and persist a schedule for one user. Explanations are generated for goals whose
 * status isn't plainly on track; the AI only words them (explain.ts).
 */
export async function runSchedule(
  db: Db,
  userId: string,
  opts: { now: Date; trigger: string; provider: LLMProvider | null; style?: string },
): Promise<RunOutcome> {
  const started = performance.now();
  const draft = await loadSchedulingInput(db, userId, opts.now);
  const result = schedule(draft);
  // The defaulted input the engine used (for titles and facts).
  const input = schedulingInputSchema.parse(draft);

  const previous = await db.from("schedule_runs").select("report").eq("user_id", userId).order("ran_at", { ascending: false }).limit(1).maybeSingle();
  const prevResult = (previous.data?.report as unknown as ScheduleResult | undefined) ?? null;
  const diff = diffResults(prevResult, result);

  const explanations: Record<string, Explanation> = {};
  for (const g of result.goals) {
    if (g.status === "on_track" || g.status === "done") continue;
    explanations[g.goalId] = await explainSchedule(opts.provider, buildExplanationFacts(result, input, g.goalId, diff), { style: opts.style });
  }

  const payload = toWritePayload(result, input);
  const run = {
    trigger: opts.trigger,
    engine_version: ENGINE_VERSION,
    input_hash: result.inputHash,
    task_count: input.tasks.length,
    infeasible: payload.infeasible,
    report: result,
    explanations,
    duration_ms: Math.round(performance.now() - started),
  };
  const { data, error } = await db.rpc("apply_schedule_run", {
    p_user_id: userId,
    p_now: opts.now.toISOString(),
    p_run: run as unknown as Json,
    p_blocks: payload.blocks as unknown as Json,
    p_task_dues: payload.dues as unknown as Json,
    p_milestones: payload.milestones as unknown as Json,
  });
  if (error || !data) throw new Error(`apply_schedule_run failed: ${error?.message ?? "no id"}`);

  await notifyRisks(db, userId, result, prevResult, input, explanations, opts.now);
  return { runId: data, result, explanations };
}

/** One notification per newly at-risk milestone or newly infeasible goal per day. */
async function notifyRisks(db: Db, userId: string, result: ScheduleResult, prev: ScheduleResult | null, input: SchedulingInput, explanations: Record<string, Explanation>, now: Date) {
  const day = now.toISOString().slice(0, 10);
  const rows: Database["public"]["Tables"]["notifications"]["Insert"][] = [];
  for (const m of result.milestones) {
    const before = prev?.milestones.find((x) => x.milestoneId === m.milestoneId)?.risk ?? "on_track";
    if (m.risk === "on_track" || m.risk === before) continue;
    const title = input.milestones.find((x) => x.id === m.milestoneId)?.title ?? "A milestone";
    rows.push({
      user_id: userId,
      type: "milestone_at_risk",
      title: `${m.risk === "late" ? "Behind schedule" : "At risk"}: ${title}`.slice(0, 200),
      body: m.recommendedTargetDate ? `At the current plan it finishes around ${m.recommendedTargetDate}.` : "Part of its work doesn't fit in your available time.",
      link_path: `/goals/${m.goalId}`,
      subject_type: "milestone",
      subject_id: m.milestoneId,
      dedup_key: `schedule:milestone:${m.milestoneId}:${m.risk}:${day}`,
      urgency: "normal",
    });
  }
  for (const g of result.goals) {
    const before = prev?.goals.find((x) => x.goalId === g.goalId)?.status;
    if (g.status !== "infeasible" || before === "infeasible") continue;
    const title = input.goals.find((x) => x.id === g.goalId)?.title ?? "A goal";
    rows.push({
      user_id: userId,
      type: "goal_at_risk",
      title: `Won't make its deadline: ${title}`.slice(0, 200),
      body: (explanations[g.goalId]?.headline ?? "The plan no longer fits before the deadline. Choose how to adjust it.").slice(0, 2000),
      link_path: `/goals/${g.goalId}`,
      subject_type: "goal",
      subject_id: g.goalId,
      dedup_key: `schedule:goal:${g.goalId}:infeasible:${day}`,
      urgency: "high",
    });
  }
  if (!rows.length) return;
  const { error } = await db.from("notifications").upsert(rows, { onConflict: "user_id,dedup_key", ignoreDuplicates: true });
  if (error) throw new Error(`notification insert failed: ${error.message}`);
}
