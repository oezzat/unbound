import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/server/errors";
import * as repo from "@/server/repo";
import { createTestUser, deleteTestUser, type Client } from "../helpers/supabase";

let user: { id: string; client: Client };
const due = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

async function expectAppError(p: Promise<unknown>, code: AppError["code"], message?: RegExp) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (message) expect((e as AppError).message).toMatch(message);
    return e as AppError;
  }
  throw new Error(`expected AppError(${code})`);
}

/** A goal with one milestone and a fully defined draft task. */
async function scaffold(title = "Run a 10K") {
  const db = user.client;
  const goal = await repo.createGoal(db, user.id, { title, targetDate: "2027-03-01", desiredOutcome: "Finish a 10K race" });
  const milestone = await repo.createMilestone(db, user.id, { goalId: goal.id, title: "Run 5K non-stop" });
  const task = await repo.createTask(db, user.id, {
    goalId: goal.id,
    milestoneId: milestone.id,
    title: "Run 3 times this week",
    definitionOfDone: "Three runs logged",
    dueAt: due(7),
    estimatedHumanMinutes: 90,
  });
  const criterion = await repo.createCriterion(db, user.id, { scope: "task", parentId: task.id, description: "3 runs logged" });
  return { goal, milestone, task, criterion };
}

beforeAll(async () => {
  user = await createTestUser("repo");
});
afterAll(async () => {
  await deleteTestUser(user.id);
});

describe("tasks", () => {
  it("supports every field the plan needs", async () => {
    const { goal, milestone } = await scaffold();
    const t = await repo.createTask(user.client, user.id, {
      goalId: goal.id,
      milestoneId: milestone.id,
      title: "Find a beginner 10K plan",
      description: "Compare plans for 3 runs a week",
      desiredOutcome: "A plan I can follow",
      definitionOfDone: "One plan chosen, with sources",
      kind: "research",
      executionOwner: "collaborative",
      priority: 2,
      estimatedHumanMinutes: 15,
      estimatedAiMinutes: 10,
      startAt: due(1),
      dueAt: due(3),
      researchRequired: true,
      researchRequirements: { question: "Best 8-week beginner 10K plans?", depth: "standard" },
    });
    expect(t).toMatchObject({
      status: "draft",
      execution_owner: "collaborative",
      estimated_ai_minutes: 10,
      research_required: true,
      version: 1,
    });
  });

  it("can't leave draft until it is fully defined, and says what's missing", async () => {
    const { goal } = await scaffold();
    const t = await repo.createTask(user.client, user.id, { goalId: goal.id, title: "Vague task" });
    const err = await expectAppError(repo.transitionTask(user.client, t.id, "ready", t.version), "validation");
    expect(err.message).toMatch(/due date, definition of done, completion criterion/);
  });

  it("requires research requirements when research is required", async () => {
    const { goal } = await scaffold();
    const t = await repo.createTask(user.client, user.id, {
      goalId: goal.id,
      title: "Research shoes",
      definitionOfDone: "Shortlist of 3",
      dueAt: due(2),
      researchRequired: true,
    });
    await repo.createCriterion(user.client, user.id, { scope: "task", parentId: t.id, description: "Shortlist exists" });
    await expectAppError(repo.transitionTask(user.client, t.id, "ready", t.version), "validation", /research requirements/);
  });

  it("moves through its lifecycle and records timestamps and audit entries", async () => {
    const { task, criterion } = await scaffold();
    const ready = await repo.transitionTask(user.client, task.id, "ready", task.version);
    const started = await repo.transitionTask(user.client, task.id, "in_progress", ready.version);
    expect(started.started_at).not.toBeNull();

    await expectAppError(repo.transitionTask(user.client, task.id, "done", started.version), "validation", /criteria/);
    await repo.decideVerification(user.client, { criterionId: criterion.id, verdict: "verified", expectedVersion: criterion.version });
    const done = await repo.transitionTask(user.client, task.id, "done", started.version);
    expect(done.status).toBe("done");
    expect(done.completed_at).not.toBeNull();

    const { data: audit } = await user.client.from("audit_logs").select("after").eq("subject_id", task.id).eq("action", "task.status_changed").order("created_at");
    expect(audit?.map((a) => (a.after as { status: string }).status)).toEqual(["ready", "in_progress", "done"]);
  });

  it("rejects transitions that aren't in the state machine", async () => {
    const { task } = await scaffold();
    await expectAppError(repo.transitionTask(user.client, task.id, "done", task.version), "validation", /draft to done/);
  });

  it("blocks status changes outside the transition functions", async () => {
    const { task } = await scaffold();
    const upd = await user.client.from("tasks").update({ status: "ready" }).eq("id", task.id);
    expect(upd.error?.code).toBe("UB002");
    const ins = await user.client.from("tasks").insert({ user_id: user.id, title: "Sneaky", status: "done", completed_at: new Date().toISOString() });
    expect(ins.error?.code).toBe("UB002");
  });

  it("enforces optimistic concurrency on edits and transitions", async () => {
    const { task } = await scaffold();
    const v2 = await repo.updateTask(user.client, task.id, task.version, { priority: 1 });
    expect(v2.version).toBe(task.version + 1);
    await expectAppError(repo.updateTask(user.client, task.id, task.version, { priority: 5 }), "conflict");
    await expectAppError(repo.transitionTask(user.client, task.id, "ready", task.version), "conflict");
    const fresh = await repo.getTask(user.client, task.id);
    expect(fresh.priority).toBe(1);
  });

  it("only one of two concurrent writers with the same version wins", async () => {
    const { task } = await scaffold();
    const results = await Promise.allSettled([
      repo.updateTask(user.client, task.id, task.version, { title: "Writer A" }),
      repo.updateTask(user.client, task.id, task.version, { title: "Writer B" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("keeps subtasks one level deep and in the parent's goal", async () => {
    const { goal, task } = await scaffold();
    const child = await repo.createTask(user.client, user.id, { goalId: goal.id, parentTaskId: task.id, title: "Monday run" });
    await expectAppError(
      repo.createTask(user.client, user.id, { goalId: goal.id, parentTaskId: child.id, title: "Too deep" }),
      "validation",
      /one level/,
    );
    const other = await repo.createGoal(user.client, user.id, { title: "Other goal" });
    await expectAppError(
      repo.createTask(user.client, user.id, { goalId: other.id, parentTaskId: task.id, title: "Wrong goal" }),
      "validation",
      /same goal/,
    );
  });

  it("won't complete a parent with open subtasks", async () => {
    const { goal, task, criterion } = await scaffold();
    await repo.createTask(user.client, user.id, { goalId: goal.id, parentTaskId: task.id, title: "Open subtask" });
    const ready = await repo.transitionTask(user.client, task.id, "ready", task.version);
    const started = await repo.transitionTask(user.client, task.id, "in_progress", ready.version);
    await repo.decideVerification(user.client, { criterionId: criterion.id, verdict: "verified", expectedVersion: criterion.version });
    await expectAppError(repo.transitionTask(user.client, task.id, "done", started.version), "validation", /subtasks/);
  });

  it("rejects a milestone from a different goal", async () => {
    const a = await scaffold("Goal A");
    const b = await scaffold("Goal B");
    await expectAppError(
      repo.createTask(user.client, user.id, { goalId: a.goal.id, milestoneId: b.milestone.id, title: "Mismatch" }),
      "validation",
      /different goal/,
    );
  });
});

describe("dependencies", () => {
  async function chain() {
    const { goal } = await scaffold();
    const mk = async (title: string) => {
      const t = await repo.createTask(user.client, user.id, { goalId: goal.id, title, definitionOfDone: "done", dueAt: due(5) });
      await repo.createCriterion(user.client, user.id, { scope: "task", parentId: t.id, description: "done" });
      return repo.transitionTask(user.client, t.id, "ready", t.version);
    };
    const [a, b, c] = [await mk("A"), await mk("B"), await mk("C")];
    await repo.addDependency(user.client, user.id, { predecessorId: a.id, successorId: b.id });
    await repo.addDependency(user.client, user.id, { predecessorId: b.id, successorId: c.id });
    return { a, b, c };
  }

  it("prevents direct and indirect cycles", async () => {
    const { a, b, c } = await chain();
    await expectAppError(repo.addDependency(user.client, user.id, { predecessorId: c.id, successorId: a.id }), "conflict", /cycle/);
    await expectAppError(repo.addDependency(user.client, user.id, { predecessorId: b.id, successorId: a.id }), "conflict", /cycle/);
    await expectAppError(repo.addDependency(user.client, user.id, { predecessorId: a.id, successorId: a.id }), "validation");
  });

  it("prevents a cycle created by two concurrent inserts", async () => {
    const { goal } = await scaffold();
    const x = await repo.createTask(user.client, user.id, { goalId: goal.id, title: "X" });
    const y = await repo.createTask(user.client, user.id, { goalId: goal.id, title: "Y" });
    const results = await Promise.allSettled([
      repo.addDependency(user.client, user.id, { predecessorId: x.id, successorId: y.id }),
      repo.addDependency(user.client, user.id, { predecessorId: y.id, successorId: x.id }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("derives blocked/actionable and blocks starting early", async () => {
    const { a, b, c } = await chain();
    const readiness = await repo.getTaskReadiness(user.client, [a.id, b.id, c.id]);
    const byId = Object.fromEntries(readiness.map((r) => [r.task_id, r]));
    expect(byId[a.id].is_actionable).toBe(true);
    expect(byId[b.id].is_blocked).toBe(true);
    expect(byId[c.id].unmet_predecessor_count).toBe(1);

    await expectAppError(repo.transitionTask(user.client, b.id, "in_progress", b.version), "validation", /depends on/);
    expect((await repo.listBlockers(user.client, b.id)).map((t) => t.id)).toEqual([a.id]);
  });
});

describe("verification", () => {
  it("requires evidence for evidence-verified criteria", async () => {
    const { goal } = await scaffold();
    const c = await repo.createCriterion(user.client, user.id, {
      scope: "goal",
      parentId: goal.id,
      description: "Race result posted",
      verificationMethod: "evidence",
    });
    await expectAppError(
      repo.decideVerification(user.client, { criterionId: c.id, verdict: "verified", expectedVersion: c.version }),
      "validation",
      /Attach evidence/,
    );
    const ev = await repo.submitEvidence(user.client, user.id, { evidenceType: "link", criterionId: c.id, url: "https://example.com/results" });
    const v = await repo.decideVerification(user.client, { criterionId: c.id, verdict: "verified", evidenceIds: [ev.id], expectedVersion: c.version });
    expect(v.status).toBe("verified");
  });

  it("checks metric evidence against the target", async () => {
    const { goal } = await scaffold();
    const c = await repo.createCriterion(user.client, user.id, {
      scope: "goal",
      parentId: goal.id,
      description: "Run 10 km",
      criterionType: "metric",
      metricTarget: 10,
      metricUnit: "km",
      metricComparator: "gte",
      verificationMethod: "metric",
    });
    const short = await repo.submitEvidence(user.client, user.id, { evidenceType: "metric", criterionId: c.id, metricValue: 9.2 });
    await expectAppError(
      repo.decideVerification(user.client, { criterionId: c.id, verdict: "verified", evidenceIds: [short.id], expectedVersion: c.version }),
      "validation",
      /doesn't meet the target/,
    );
    const ok = await repo.submitEvidence(user.client, user.id, { evidenceType: "metric", criterionId: c.id, metricValue: 10.1 });
    const v = await repo.decideVerification(user.client, { criterionId: c.id, verdict: "verified", evidenceIds: [ok.id], expectedVersion: c.version });
    expect(v.status).toBe("verified");
  });

  it("rejects evidence that belongs to another criterion", async () => {
    const { goal } = await scaffold();
    const c1 = await repo.createCriterion(user.client, user.id, { scope: "goal", parentId: goal.id, description: "One", verificationMethod: "evidence" });
    const c2 = await repo.createCriterion(user.client, user.id, { scope: "goal", parentId: goal.id, description: "Two", verificationMethod: "evidence" });
    const ev = await repo.submitEvidence(user.client, user.id, { evidenceType: "note", criterionId: c1.id, note: "proof" });
    await expectAppError(
      repo.decideVerification(user.client, { criterionId: c2.id, verdict: "verified", evidenceIds: [ev.id], expectedVersion: c2.version }),
      "validation",
      /does not belong/,
    );
  });

  it("keeps an append-only decision history", async () => {
    const { criterion } = await scaffold();
    const v1 = await repo.decideVerification(user.client, { criterionId: criterion.id, verdict: "verified", expectedVersion: criterion.version });
    await repo.decideVerification(user.client, { criterionId: criterion.id, verdict: "unverified", expectedVersion: v1.version });
    const { data } = await user.client.from("verifications").select("verdict").eq("criterion_id", criterion.id).order("created_at");
    expect(data?.map((d) => d.verdict)).toEqual(["verified", "unverified"]);
    const upd = await user.client.from("verifications").update({ verdict: "verified" }).eq("criterion_id", criterion.id);
    expect(upd.error).not.toBeNull();
  });
});

describe("goals", () => {
  it("activates only with a milestone, an outcome criterion and a ready task", async () => {
    const { goal, task } = await scaffold();
    const planning = await repo.transitionGoal(user.client, goal.id, "planning", goal.version);
    const err = await expectAppError(repo.transitionGoal(user.client, goal.id, "active", planning.version), "validation");
    expect(err.message).toMatch(/outcome criterion, ready task/);

    await repo.createCriterion(user.client, user.id, { scope: "goal", parentId: goal.id, description: "Finish a 10K" });
    await repo.transitionTask(user.client, task.id, "ready", task.version);
    const active = await repo.transitionGoal(user.client, goal.id, "active", planning.version);
    expect(active.status).toBe("active");
  });

  it("is achieved only when every required outcome criterion is verified", async () => {
    const { goal, task } = await scaffold();
    const c1 = await repo.createCriterion(user.client, user.id, { scope: "goal", parentId: goal.id, description: "Finish a 10K" });
    await repo.createCriterion(user.client, user.id, { scope: "goal", parentId: goal.id, description: "Nice to have", required: false });
    await repo.transitionTask(user.client, task.id, "ready", task.version);
    let g = await repo.transitionGoal(user.client, goal.id, "planning", goal.version);
    g = await repo.transitionGoal(user.client, goal.id, "active", g.version);

    await expectAppError(repo.transitionGoal(user.client, goal.id, "achieved", g.version), "validation", /outcome criteria/);
    expect((await repo.getGoalProgress(user.client, goal.id)).ratio).toBe(0);

    await repo.decideVerification(user.client, { criterionId: c1.id, verdict: "verified", expectedVersion: c1.version });
    expect(await repo.getGoalProgress(user.client, goal.id)).toEqual({ verified: 1, total: 1, ratio: 1 });
    const achieved = await repo.transitionGoal(user.client, goal.id, "achieved", g.version);
    expect(achieved.achieved_at).not.toBeNull();
  });

  it("abandoning cancels open tasks and milestones", async () => {
    const { goal, task, milestone } = await scaffold();
    await repo.transitionGoal(user.client, goal.id, "abandoned", goal.version);
    expect((await repo.getTask(user.client, task.id)).status).toBe("cancelled");
    expect((await repo.listMilestones(user.client, goal.id)).find((m) => m.id === milestone.id)?.status).toBe("cancelled");
  });
});

describe("milestones", () => {
  it("complete only when their tasks are finished and criteria verified", async () => {
    const { milestone, task, criterion } = await scaffold();
    const mc = await repo.createCriterion(user.client, user.id, { scope: "milestone", parentId: milestone.id, description: "5K non-stop" });
    await expectAppError(repo.transitionMilestone(user.client, milestone.id, "done", milestone.version), "validation", /tasks/);

    let t = await repo.transitionTask(user.client, task.id, "ready", task.version);
    t = await repo.transitionTask(user.client, task.id, "in_progress", t.version);
    await repo.decideVerification(user.client, { criterionId: criterion.id, verdict: "verified", expectedVersion: criterion.version });
    await repo.transitionTask(user.client, task.id, "done", t.version);
    await expectAppError(repo.transitionMilestone(user.client, milestone.id, "done", milestone.version), "validation", /criteria/);

    await repo.decideVerification(user.client, { criterionId: mc.id, verdict: "verified", expectedVersion: mc.version });
    const done = await repo.transitionMilestone(user.client, milestone.id, "done", milestone.version);
    expect(done.completed_at).not.toBeNull();
  });
});
