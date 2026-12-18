import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runSchedule } from "@/server/scheduling/service";
import { adminClient, createTestUser, deleteTestUser, type Client } from "../helpers/supabase";

let user: { id: string; client: Client };
let other: { id: string; client: Client };
const admin = adminClient();
const now = new Date("2027-01-04T13:00:00Z"); // Monday 08:00 in New York
let ids: { goal: string; milestone: string; a: string; b: string; locked: string; done: string };

function ok<R extends { data: unknown; error: { message: string } | null }>(res: R): NonNullable<R["data"]> {
  if (res.error) throw new Error(res.error.message);
  if (res.data === null || res.data === undefined) throw new Error("no data");
  return res.data as NonNullable<R["data"]>;
}

beforeAll(async () => {
  user = await createTestUser("sched");
  other = await createTestUser("sched-other");
  ok(await admin.from("profiles").update({ timezone: "America/New_York" }).eq("user_id", user.id).select());
  ok(await admin.from("user_preferences").update({ weekly_available_minutes: 600, max_daily_load_pct: 100 }).eq("user_id", user.id).select());
  ok(await admin.from("availability_windows").delete().eq("user_id", user.id).select());
  ok(
    await admin
      .from("availability_windows")
      .insert([1, 2, 3, 4, 5].map((d) => ({ user_id: user.id, day_of_week: d, start_time: "09:00", end_time: "17:00" })))
      .select(),
  );
  // A two-hour meeting on Monday morning.
  ok(await admin.from("availability_exceptions").insert({ user_id: user.id, starts_at: "2027-01-04T14:00:00Z", ends_at: "2027-01-04T16:00:00Z", kind: "commitment", note: "Team sync" }).select());

  const goal = ok(await admin.from("goals").insert({ user_id: user.id, title: "Publish the guide", target_date: "2027-01-29", status: "active" }).select("id").single());
  const milestone = ok(await admin.from("milestones").insert({ user_id: user.id, goal_id: goal.id, title: "Draft done" }).select("id").single());
  const mk = (title: string, extra: Record<string, unknown> = {}) =>
    admin
      .from("tasks")
      .insert({ user_id: user.id, goal_id: goal.id, milestone_id: milestone.id, title, status: "ready", estimated_human_minutes: 120, ...extra })
      .select("id")
      .single()
      .then(ok);
  const a = await mk("Outline", { due_at: "2027-01-01T22:00:00Z", wait_minutes: 1440 });
  const b = await mk("Write draft", { estimated_human_minutes: 300 });
  const locked = await mk("Send to editor", { due_at: "2027-01-20T22:00:00Z", due_locked: true });
  const done = await mk("Pick a topic", { status: "done", completed_at: "2027-01-03T15:00:00Z" });
  ok(await admin.from("task_dependencies").insert({ user_id: user.id, predecessor_id: a.id, successor_id: b.id }).select());
  ok(await admin.from("task_schedules").insert({ user_id: user.id, task_id: locked.id, starts_at: "2027-01-06T19:00:00Z", ends_at: "2027-01-06T20:00:00Z", pinned: true }).select());
  ids = { goal: goal.id, milestone: milestone.id, a: a.id, b: b.id, locked: locked.id, done: done.id };
});

afterAll(async () => {
  await deleteTestUser(user.id);
  await deleteTestUser(other.id);
});

describe("runSchedule", () => {
  it("writes blocks, recommended deadlines, status and milestone dates, and never the goal deadline", async () => {
    const { runId, result } = await runSchedule(admin, user.id, { now, trigger: "manual", provider: null });
    expect(result.issues).toEqual([]);

    const blocks = ok(await admin.from("task_schedules").select("task_id, starts_at, ends_at, pinned, schedule_run_id").eq("user_id", user.id).order("starts_at"));
    const unpinned = blocks.filter((b) => !b.pinned);
    expect(unpinned.length).toBeGreaterThan(0);
    expect(unpinned.every((b) => b.schedule_run_id === runId)).toBe(true);
    // The meeting (09:00–11:00 local) is left free; work starts after it.
    expect(Date.parse(unpinned[0].starts_at)).toBe(Date.parse("2027-01-04T16:00:00Z"));
    // Dependency plus a one-day wait.
    const aEnd = Math.max(...unpinned.filter((x) => x.task_id === ids.a).map((x) => Date.parse(x.ends_at)));
    const bStart = Math.min(...unpinned.filter((x) => x.task_id === ids.b).map((x) => Date.parse(x.starts_at)));
    expect(bStart).toBeGreaterThanOrEqual(aEnd + 86_400_000);

    const tasks = ok(await admin.from("tasks").select("id, status, due_at, due_locked").eq("user_id", user.id));
    const byId = new Map(tasks.map((t) => [t.id, t]));
    expect(Date.parse(byId.get(ids.a)!.due_at!)).toBeGreaterThan(now.getTime()); // overdue, unlocked → realistic again
    expect(Date.parse(byId.get(ids.locked)!.due_at!)).toBe(Date.parse("2027-01-20T22:00:00Z")); // locked → untouched
    expect(byId.get(ids.a)!.status).toBe("scheduled");
    expect(byId.get(ids.done)!.status).toBe("done");

    const goal = ok(await admin.from("goals").select("target_date").eq("id", ids.goal).single());
    expect(goal.target_date).toBe("2027-01-29");
    const milestone = ok(await admin.from("milestones").select("target_date, risk").eq("id", ids.milestone).single());
    expect(milestone.target_date).not.toBeNull();
    expect(milestone.risk).toBe("on_track");
  });

  it("replaces its own blocks on a rerun and keeps pins", async () => {
    const first = ok(await admin.from("task_schedules").select("id").eq("user_id", user.id).eq("pinned", false));
    await runSchedule(admin, user.id, { now, trigger: "task_changed", provider: null });
    const after = ok(await admin.from("task_schedules").select("id, pinned").eq("user_id", user.id));
    expect(after.filter((b) => !b.pinned)).toHaveLength(first.length);
    expect(after.filter((b) => b.pinned)).toHaveLength(1);
    expect(ok(await admin.from("schedule_runs").select("id").eq("user_id", user.id))).toHaveLength(2);
  });

  it("flags an infeasible goal with alternatives and one notification, without moving the deadline", async () => {
    ok(await admin.from("tasks").update({ estimated_human_minutes: 6000 }).eq("id", ids.b).select());
    const { result, explanations } = await runSchedule(admin, user.id, { now, trigger: "task_changed", provider: null });
    const g = result.goals.find((x) => x.goalId === ids.goal)!;
    expect(g.status).toBe("infeasible");
    expect(g.alternatives.length).toBeGreaterThan(0);
    expect(explanations[ids.goal].source).toBe("deterministic");
    const goal = ok(await admin.from("goals").select("target_date").eq("id", ids.goal).single());
    expect(goal.target_date).toBe("2027-01-29");
    await runSchedule(admin, user.id, { now, trigger: "task_changed", provider: null });
    const notes = ok(await admin.from("notifications").select("type").eq("user_id", user.id).eq("type", "goal_at_risk"));
    expect(notes).toHaveLength(1);
  });
});

describe("schedule_runs access", () => {
  it("lets users read only their own runs and never write them", async () => {
    expect(ok(await user.client.from("schedule_runs").select("id")).length).toBeGreaterThan(0);
    expect(ok(await other.client.from("schedule_runs").select("id"))).toHaveLength(0);
    const insert = await user.client.from("schedule_runs").insert({
      user_id: user.id,
      trigger: "manual",
      engine_version: "x",
      input_hash: "x",
      task_count: 0,
      block_count: 0,
      report: {},
      duration_ms: 0,
    });
    expect(insert.error).not.toBeNull();
    const rpc = await user.client.rpc("apply_schedule_run", { p_user_id: user.id, p_now: now.toISOString(), p_run: {}, p_blocks: [], p_task_dues: [], p_milestones: [] });
    expect(rpc.error).not.toBeNull();
  });

  it("lets users lock a task deadline and a milestone date", async () => {
    const t = ok(await user.client.from("tasks").update({ due_locked: true }).eq("id", ids.a).select("due_locked").single());
    expect(t.due_locked).toBe(true);
    const bad = await user.client.from("milestones").update({ target_date_locked: true, target_date: null }).eq("id", ids.milestone).select();
    expect(bad.error).not.toBeNull();
  });
});
