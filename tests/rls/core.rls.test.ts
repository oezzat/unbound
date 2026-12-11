import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as repo from "@/server/repo";
import { adminClient, anonClient, createTestUser, deleteTestUser, type Client } from "../helpers/supabase";

let a: { id: string; client: Client };
let b: { id: string; client: Client };
const ids: Record<string, string> = {};

beforeAll(async () => {
  a = await createTestUser("core-a");
  b = await createTestUser("core-b");
  const admin = adminClient();

  // User A's data, created through A's own session.
  const goal = await repo.createGoal(a.client, a.id, { title: "A's goal" });
  const ms = await repo.createMilestone(a.client, a.id, { goalId: goal.id, title: "A's milestone" });
  const task = await repo.createTask(a.client, a.id, { goalId: goal.id, milestoneId: ms.id, title: "A's task" });
  const task2 = await repo.createTask(a.client, a.id, { goalId: goal.id, title: "A's second task" });
  const dep = await repo.addDependency(a.client, a.id, { predecessorId: task.id, successorId: task2.id });
  const crit = await repo.createCriterion(a.client, a.id, { scope: "task", parentId: task.id, description: "A's criterion" });
  const ev = await repo.submitEvidence(a.client, a.id, { evidenceType: "note", criterionId: crit.id, note: "A's evidence" });
  const conv = (await a.client.from("conversations").insert({ user_id: a.id, goal_id: goal.id, kind: "goal_intake" }).select().single()).data!;
  await a.client.from("messages").insert({ user_id: a.id, conversation_id: conv.id, role: "user", content: "Hi" });
  await a.client.from("task_resources").insert({ user_id: a.id, task_id: task.id, resource_type: "link", title: "Plan", url: "https://example.com" });
  await a.client.from("task_artifacts").insert({ user_id: a.id, task_id: task.id, artifact_type: "document", title: "Notes" });
  await a.client.from("task_schedules").insert({ user_id: a.id, task_id: task.id, starts_at: "2027-01-04T09:00:00Z", ends_at: "2027-01-04T10:00:00Z" });

  // Rows only jobs (service role) can create.
  const run = (await admin.from("agent_runs").insert({ user_id: a.id, agent: "researcher", task_id: task.id, trigger: "test", idempotency_key: `t-${a.id}` }).select().single()).data!;
  await admin.from("agent_actions").insert({ user_id: a.id, agent_run_id: run.id, seq: 0, action_type: "llm_call", status: "ok" });
  const appr = (await admin.from("approval_requests").insert({ user_id: a.id, action_type: "apply_plan", target_type: "goal", target_id: goal.id, target_version: 1, payload: {}, requested_by: "agent:planner" }).select().single()).data!;
  const note = (await admin.from("notifications").insert({ user_id: a.id, type: "approval_needed", title: "Review plan", dedup_key: `n-${a.id}` }).select().single()).data!;
  const ci = (await admin.from("check_ins").insert({ user_id: a.id, goal_id: goal.id, check_in_type: "missed_work", prompt: "What got in the way?" }).select().single()).data!;
  await admin.from("integrations").insert({ user_id: a.id, provider: "google_calendar", external_account_id: "acct" });
  await admin.from("outbox_events").insert({ user_id: a.id, event_name: "test", payload: {} });

  Object.assign(ids, { goal: goal.id, ms: ms.id, task: task.id, dep: dep.id, crit: crit.id, ev: ev.id, conv: conv.id, run: run.id, appr: appr.id, note: note.id, ci: ci.id });
});

afterAll(async () => {
  await Promise.all([deleteTestUser(a.id), deleteTestUser(b.id)]);
});

const TABLES = [
  "goals", "milestones", "tasks", "task_dependencies", "task_schedules", "task_resources", "task_artifacts",
  "criteria", "completion_evidence", "verifications", "agent_runs", "agent_actions", "approval_requests",
  "conversations", "messages", "check_ins", "notifications", "integrations", "availability_exceptions",
  "outbox_events", "task_readiness",
] as const;

describe("core tenant isolation", () => {
  it.each(TABLES)("user B sees none of user A's %s", async (table) => {
    const { data, error } = await b.client.from(table as "goals").select("user_id").eq("user_id", a.id);
    expect(error ? [] : data).toEqual([]);
  });

  it.each(TABLES)("anon sees nothing in %s", async (table) => {
    const { data, error } = await anonClient().from(table as "goals").select("user_id");
    expect(error ? [] : data).toEqual([]);
  });

  it("user A sees their own rows", async () => {
    for (const table of ["goals", "tasks", "agent_runs", "approval_requests", "notifications", "check_ins"] as const) {
      const { data } = await a.client.from(table).select("id");
      expect(data?.length, table).toBeGreaterThan(0);
    }
  });

  it("user B cannot attach their own rows to user A's goal, task or criterion", async () => {
    const t = await b.client.from("tasks").insert({ user_id: b.id, goal_id: ids.goal, title: "Hijack" });
    expect(t.error).not.toBeNull();
    const c = await b.client.from("criteria").insert({ user_id: b.id, scope: "task", task_id: ids.task, description: "x" });
    expect(c.error).not.toBeNull();
    const e = await b.client.from("completion_evidence").insert({ user_id: b.id, criterion_id: ids.crit, evidence_type: "note", note: "x" });
    expect(e.error).not.toBeNull();
    const m = await b.client.from("messages").insert({ user_id: b.id, conversation_id: ids.conv, role: "user", content: "x" });
    expect(m.error).not.toBeNull();
    const ownTask = await repo.createTask(b.client, b.id, { title: "B's task" });
    const d = await b.client.from("task_dependencies").insert({ user_id: b.id, predecessor_id: ids.task, successor_id: ownTask.id });
    expect(d.error).not.toBeNull();
  });

  it("user B cannot run transitions on user A's rows", async () => {
    const r = await b.client.rpc("transition_task", { p_task_id: ids.task, p_to_status: "cancelled", p_expected_version: 1 });
    expect(r.error?.code).toBe("P0002");
    const g = await b.client.rpc("transition_goal", { p_goal_id: ids.goal, p_to_status: "abandoned", p_expected_version: 1 });
    expect(g.error?.code).toBe("P0002");
    const v = await b.client.rpc("decide_verification", { p_criterion_id: ids.crit, p_verdict: "verified", p_evidence_ids: [], p_rationale: "", p_expected_version: 1 });
    expect(v.error?.code).toBe("P0002");
  });

  it("user B's updates and deletes on A's rows affect nothing", async () => {
    await b.client.from("goals").update({ title: "pwned" }).eq("id", ids.goal);
    await b.client.from("tasks").delete().eq("id", ids.task);
    await b.client.from("task_dependencies").delete().eq("id", ids.dep);
    const admin = adminClient();
    expect((await admin.from("goals").select("title").eq("id", ids.goal).single()).data?.title).toBe("A's goal");
    expect((await admin.from("tasks").select("id").eq("id", ids.task)).data).toHaveLength(1);
    expect((await admin.from("task_dependencies").select("id").eq("id", ids.dep)).data).toHaveLength(1);
  });
});

describe("job-owned tables are read-only for users", () => {
  it.each(["agent_runs", "agent_actions", "approval_requests", "notifications", "check_ins", "integrations", "outbox_events"] as const)(
    "users cannot insert into %s",
    async (table) => {
      const { error } = await a.client.from(table).insert({ user_id: a.id } as never);
      expect(error).not.toBeNull();
    },
  );

  it("users cannot approve their own approval requests directly", async () => {
    await a.client.from("approval_requests").update({ status: "approved", decided_at: new Date().toISOString() }).eq("id", ids.appr);
    expect((await adminClient().from("approval_requests").select("status").eq("id", ids.appr).single()).data?.status).toBe("pending");
  });

  it("users can mark notifications read but not rewrite them", async () => {
    const ok = await a.client.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", ids.note);
    expect(ok.error).toBeNull();
    const bad = await a.client.from("notifications").update({ title: "edited" }).eq("id", ids.note);
    expect(bad.error).not.toBeNull();
  });

  it("users can request cancellation of a run but not change its result", async () => {
    expect((await a.client.from("agent_runs").update({ cancel_requested: true }).eq("id", ids.run)).error).toBeNull();
    expect((await a.client.from("agent_runs").update({ status: "succeeded" }).eq("id", ids.run)).error).not.toBeNull();
  });

  it("users can answer a check-in", async () => {
    const r = await a.client.from("check_ins").update({ response: "reschedule", responded_at: new Date().toISOString() }).eq("id", ids.ci);
    expect(r.error).toBeNull();
  });

  it("users cannot add assistant messages or AI assessments", async () => {
    const m = await a.client.from("messages").insert({ user_id: a.id, conversation_id: ids.conv, role: "assistant", content: "fake" });
    expect(m.error).not.toBeNull();
    const v = await a.client.from("verifications").insert({ user_id: a.id, criterion_id: ids.crit, kind: "ai_assessment", verdict: "meets", decided_by: "agent:verifier" });
    expect(v.error).not.toBeNull();
  });

  it("users cannot change user_id or version on their rows", async () => {
    expect((await a.client.from("tasks").update({ user_id: b.id } as never).eq("id", ids.task)).error).not.toBeNull();
    expect((await a.client.from("tasks").update({ version: 99 } as never).eq("id", ids.task)).error).not.toBeNull();
  });
});
