import { describe, expect, it } from "vitest";
import type { LLMProvider, StructuredRequest, StructuredResponse } from "@/server/ai/provider";
import { dailyActionList } from "@/server/scheduling/daily";
import { schedule } from "@/server/scheduling/engine";
import { buildExplanationFacts, checkExplanation, deterministicExplanation, explainSchedule } from "@/server/scheduling/explain";
import { schedulingInputSchema } from "@/server/scheduling/types";
import { task, weekdays, world } from "./fixtures";

describe("daily action list", () => {
  const input = world({
    availability: { windows: weekdays(), weeklyMinutes: 600, maxDailyLoadPct: 80 },
    tasks: [
      task("overdue", 60, { dueAt: "2027-01-01T22:00:00Z" }),
      task("big", 600),
      task("research", 15, { executionOwner: "ai", aiMinutes: 60 }),
    ],
  });

  it("lists today's work in order, within today's capacity", () => {
    const r = schedule(input);
    const day = dailyActionList(r, input);
    expect(day.date).toBe("2027-01-04");
    expect(day.capacityMinutes).toBe(120); // 600 min a week over 5 days
    expect(day.plannedMinutes).toBeLessThanOrEqual(day.capacityMinutes);
    expect(day.manageable).toBe(true);
    expect(day.actions[0]).toMatchObject({ taskId: "overdue", reason: "overdue", title: "Task overdue" });
    expect(day.actions.map((a) => a.startsAt)).toEqual([...day.actions.map((a) => a.startsAt)].sort());
    expect(day.agentWork).toEqual([{ taskId: "research", title: "Task research", finishesAt: "2027-01-04T14:00:00.000Z" }]);
  });

  it("lists overdue work that has no time today separately", () => {
    const full = world({
      availability: { windows: weekdays(), weeklyMinutes: 300, maxDailyLoadPct: 100 },
      tasks: [task("first", 60, { dueAt: "2027-01-01T22:00:00Z", priority: 1 }), task("second", 60, { dueAt: "2027-01-02T22:00:00Z", priority: 2 })],
    });
    const day = dailyActionList(schedule(full), full);
    expect(day.actions.map((a) => a.taskId)).toEqual(["first"]);
    expect(day.overdueNotToday).toEqual(["second"]);
  });

  it("shows another day's plan on request and nothing for past days", () => {
    const r = schedule(input);
    expect(dailyActionList(r, input, "2027-01-05").actions.length).toBeGreaterThan(0);
    expect(dailyActionList(r, input, "2027-01-01").capacityMinutes).toBe(0);
  });
});

class ScriptedProvider implements LLMProvider {
  readonly id = "scripted";
  readonly model = "scripted";
  calls: StructuredRequest<never>[] = [];
  constructor(private readonly output: unknown, private readonly fail = false) {}
  async generateStructured(req: StructuredRequest<never>): Promise<StructuredResponse> {
    this.calls.push(req);
    if (this.fail) throw new Error("boom");
    return { output: this.output, text: JSON.stringify(this.output), stopReason: "end", usage: { inputTokens: 1, outputTokens: 1 }, model: this.model };
  }
}

describe("schedule explanations", () => {
  const input = schedulingInputSchema.parse(
    world({
      goals: [{ id: "g", title: "Write the report", deadline: "2027-01-05" }],
      tasks: [task("a", 600, { title: "Draft the report" }), task("b", 480, { title: "Edit", predecessors: ["a"] })],
      config: { contingencyPct: 0, maxTaskMinutesPerDay: 480 },
    }),
  );
  const result = schedule(input);
  const facts = buildExplanationFacts(result, input, "g");

  it("builds facts from the engine result only", () => {
    expect(facts.goal).toMatchObject({ title: "Write the report", deadline: "2027-01-05", status: "infeasible" });
    expect(facts.criticalPath.map((c) => c.title)).toEqual(["Draft the report", "Edit"]);
    expect(facts.alternatives.map((a) => a.option)).toEqual(["increase_time", "reduce_scope", "extend_deadline"].filter((k) => result.goals[0].alternatives.some((a) => a.kind === k)));
  });

  it("explains deterministically without a provider, and never offers to change the deadline itself", async () => {
    const e = await explainSchedule(null, facts);
    expect(e.source).toBe("deterministic");
    expect(e.headline).toMatch(/won't make its Tue, Jan 5, 2027 deadline/);
    expect(e.points.join(" ")).toMatch(/Your deadline stays as it is unless you choose to change it/);
    expect(e).toEqual(deterministicExplanation(facts));
  });

  it("uses the model's wording when it sticks to the facts", async () => {
    const p = new ScriptedProvider({
      headline: `This won't be done by ${facts.goal.deadlineDay}.`,
      points: ["[T1] takes longer than the time you have before it."],
      taskRefs: ["T1"],
    });
    const e = await explainSchedule(p, facts);
    expect(e.source).toBe("ai");
    expect(e.points[0]).toBe('"Draft the report" takes longer than the time you have before it.');
    expect(p.calls[0].messages[0].content).toContain("<facts>");
  });

  it("falls back when the model invents numbers or tasks, or fails", async () => {
    const invented = new ScriptedProvider({ headline: "You need 37 more hours.", points: [], taskRefs: [] });
    expect((await explainSchedule(invented, facts)).source).toBe("deterministic");
    const unknownRef = new ScriptedProvider({ headline: "Fine.", points: ["[T9] is late."], taskRefs: ["T9"] });
    expect(checkExplanation({ headline: "Fine.", points: ["[T9] is late."], taskRefs: ["T9"] }, facts)).toContain("Unknown task ref T9.");
    expect((await explainSchedule(unknownRef, facts)).source).toBe("deterministic");
    expect((await explainSchedule(new ScriptedProvider(null, true), facts)).source).toBe("deterministic");
  });
});
