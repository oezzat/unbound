import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LLMProvider, StructuredResponse } from "@/server/ai/provider";
import { AppError } from "@/server/errors";
import { intakeAccount } from "@/server/intake/account";
import { buildApproval, reviewFormSchema } from "@/server/intake/approve";
import { SCENARIOS, type ScenarioName } from "@/server/intake/fixtures";
import { answerIntake, createIntake, getIntake, interpretIntake, readInterpretation } from "@/server/intake/service";
import { dayKey } from "@/lib/format";
import { createTestUser, deleteTestUser, type Client } from "../helpers/supabase";

let user: { id: string; client: Client };
let other: { id: string; client: Client };

/** Replays one scenario's scripted output for every call. */
function scripted(name: ScenarioName): LLMProvider {
  return {
    id: "scripted",
    model: "scripted-model",
    async generateStructured(): Promise<StructuredResponse> {
      const output = SCENARIOS[name](dayKey(new Date(), "UTC")).output;
      return { output, text: JSON.stringify(output), stopReason: "end", usage: { inputTokens: 10, outputTokens: 5 }, model: "scripted-model" };
    },
  };
}

async function capture(name: ScenarioName, client = user.client, id = user.id) {
  const sc = SCENARIOS[name](dayKey(new Date(), "UTC"));
  const { intakeId, goalId } = await createIntake(client, id, sc.intent, sc.intent.slice(0, 60));
  const account = { ...(await intakeAccount(client, id)), timezone: "UTC" };
  const row = await interpretIntake(client, await getIntake(client, intakeId), account, scripted(name));
  return { intakeId, goalId, row, account, intent: sc.intent };
}

async function approve(intakeId: string, over: Record<string, string> = {}) {
  const row = await getIntake(user.client, intakeId);
  const i = readInterpretation(row)!;
  const form = reviewFormSchema.parse({
    intakeId,
    revision: String(row.revision),
    title: i.title,
    desiredOutcome: i.desiredOutcome.value ?? "Something",
    targetDate: i.deadline.date ?? "",
    hoursPerWeek: i.availableTime.hoursPerWeek?.toString() ?? "",
    criteria: i.successCriteria.map((c) => c.description).join("\n"),
    ...over,
  });
  const a = buildApproval({ form, interpretation: i, originalIntent: row.original_intent, today: dayKey(new Date(), "UTC") });
  return user.client.rpc("approve_goal_intake", {
    p_intake_id: intakeId,
    p_expected_revision: form.revision,
    p_goal: a.goal,
    p_criteria: a.criteria,
    p_approved: a.approved as never,
  });
}

beforeAll(async () => {
  user = await createTestUser("intake");
  other = await createTestUser("intake-other");
});
afterAll(async () => {
  await deleteTestUser(user.id);
  await deleteTestUser(other.id);
});

describe("goal capture", () => {
  it("keeps the user's words on the goal and the intake, and stores the interpretation", async () => {
    const { goalId, row, intent } = await capture("japan");
    expect(row.status).toBe("needs_answers");
    expect(row.revision).toBe(1);
    expect(row.original_intent).toBe(intent);
    expect(row.model).toBe("scripted-model");
    expect(row.usage).toMatchObject({ input_tokens: 10, output_tokens: 5, calls: 1 });
    expect(readInterpretation(row)?.title).toBe("Plan a two-week trip to Japan");
    const goal = await user.client.from("goals").select().eq("id", goalId).single();
    expect(goal.data).toMatchObject({ status: "draft", original_intent: intent });
    const conv = await user.client.from("conversations").select("kind").eq("goal_id", goalId).single();
    expect(conv.data?.kind).toBe("goal_intake");
  });

  it("re-reads the goal with answers and advances the revision", async () => {
    const { intakeId, row, account } = await capture("japan");
    const q = readInterpretation(row)!.clarifyingQuestions;
    const updated = await answerIntake(user.client, row, account, { [q[0].id]: "In April", [q[1].id]: null }, row.revision, scripted("japan"));
    expect(updated.rounds).toBe(1);
    expect(updated.revision).toBe(2);
    const answers = updated.answers as Array<{ answer: string | null }>;
    expect(answers.map((a) => a.answer)).toEqual(["In April", null]);
    // both questions were answered or skipped, so nothing is asked again
    expect(readInterpretation(updated)?.clarifyingQuestions).toEqual([]);
    expect(updated.status).toBe("ready");
    expect((await getIntake(user.client, intakeId)).revision).toBe(2);
  });

  it("refuses stale answers", async () => {
    const { row, account } = await capture("job");
    await expect(answerIntake(user.client, row, account, {}, row.revision - 1, scripted("job"))).rejects.toMatchObject({ code: "conflict" });
  });

  it("records a failure without losing the goal when no AI is configured", async () => {
    const sc = SCENARIOS.simple("2026-01-01");
    const { intakeId } = await createIntake(user.client, user.id, sc.intent, sc.intent);
    const row = await interpretIntake(user.client, await getIntake(user.client, intakeId), await intakeAccount(user.client, user.id), null);
    expect(row.status).toBe("failed");
    expect(row.last_error).toMatchObject({ code: "not_configured" });
    expect(row.original_intent).toBe(sc.intent);
  });

  it("approves: the goal gets the reviewed fields and criteria, and moves to planning", async () => {
    const { intakeId, goalId, intent } = await capture("simple");
    const res = await approve(intakeId, { criteria: "New passport received\nOld passport returned" });
    expect(res.error).toBeNull();
    expect(res.data).toMatchObject({ id: goalId, status: "planning", title: "Renew my passport", original_intent: intent });
    const crit = await user.client.from("criteria").select("description, scope").eq("goal_id", goalId).order("created_at");
    expect(crit.data?.map((c) => c.description)).toEqual(["New passport received", "Old passport returned"]);
    const intake = await getIntake(user.client, intakeId);
    expect(intake.status).toBe("approved");
    expect(intake.approved).toMatchObject({ originalIntent: intent, editedFields: ["successCriteria"] });
    const audit = await user.client.from("audit_logs").select("action").eq("subject_id", goalId).eq("action", "goal.intake_approved");
    expect(audit.data).toHaveLength(1);
  });

  it("approves only the revision the user reviewed, and only once", async () => {
    const { intakeId } = await capture("simple");
    const stale = await user.client.rpc("approve_goal_intake", {
      p_intake_id: intakeId,
      p_expected_revision: 0,
      p_goal: { title: "x" },
      p_criteria: [{ description: "x" }],
      p_approved: {},
    });
    expect(stale.error?.code).toBe("UB004");
    expect((await approve(intakeId)).error).toBeNull();
    expect((await approve(intakeId)).error?.code).toBe("UB002");
  });

  it("refuses approval without success criteria", async () => {
    const { intakeId } = await capture("simple");
    const res = await user.client.rpc("approve_goal_intake", {
      p_intake_id: intakeId,
      p_expected_revision: 1,
      p_goal: { title: "x" },
      p_criteria: [],
      p_approved: {},
    });
    expect(res.error?.code).toBe("UB003");
  });

  it("can't be approved or have its words rewritten by a direct update", async () => {
    const { intakeId } = await capture("simple");
    const a = await user.client.from("goal_intakes").update({ status: "approved", approved: {}, approved_at: new Date().toISOString() }).eq("id", intakeId);
    expect(a.error?.code).toBe("UB002");
    const b = await user.client.from("goal_intakes").update({ original_intent: "something else" } as never).eq("id", intakeId);
    expect(b.error).not.toBeNull();
  });

  it("keeps the goal's original words read-only", async () => {
    const { goalId, intent } = await capture("simple");
    const res = await user.client.from("goals").update({ original_intent: "rewritten" } as never).eq("id", goalId);
    expect(res.error).not.toBeNull();
    const goal = await user.client.from("goals").select("original_intent").eq("id", goalId).single();
    expect(goal.data?.original_intent).toBe(intent);
  });

  it("is private to its owner", async () => {
    const { intakeId } = await capture("simple");
    const read = await other.client.from("goal_intakes").select().eq("id", intakeId);
    expect(read.data).toEqual([]);
    const rpc = await other.client.rpc("approve_goal_intake", {
      p_intake_id: intakeId,
      p_expected_revision: 1,
      p_goal: { title: "x" },
      p_criteria: [{ description: "x" }],
      p_approved: {},
    });
    expect(rpc.error?.code).toBe("P0002");
    await expect(getIntake(other.client, intakeId)).rejects.toBeInstanceOf(AppError);
  });
});
